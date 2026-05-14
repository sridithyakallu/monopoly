const { v4: uuidv4 } = require('uuid');
const { getBoardDefinition, getChanceCards, getCommunityChestCards } = require('./db');

const TEAM_COLORS = ['#e53935','#4fc3f7','#43a047','#ff9800','#ab47bc','#fdd835','#f06292','#1565c0'];
const STATION_RENTS = [0, 50000, 100000, 200000, 400000];
const LOAN_SLABS = [
  { principal: 500000, interest: 0.10, rounds: 5 },
  { principal: 1000000, interest: 0.10, rounds: 8 },
  { principal: 2000000, interest: 0.10, rounds: 10 },
];

let chanceIdx = 0, chestIdx = 0, chanceDeck, chestDeck;

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function initDecks() {
  chanceDeck = shuffle([...getChanceCards()]);
  chestDeck = shuffle([...getCommunityChestCards()]);
  chanceIdx = 0;
  chestIdx = 0;
}

function drawChance() { const c = chanceDeck[chanceIdx % chanceDeck.length]; chanceIdx++; return c; }
function drawChest() { const c = chestDeck[chestIdx % chestDeck.length]; chestIdx++; return c; }

function fmt(n) {
  if (n >= 100000) return '\u20b9' + (n / 100000).toFixed(1) + 'L';
  if (n >= 1000) return '\u20b9' + (n / 1000).toFixed(0) + 'K';
  return '\u20b9' + n;
}

// ===== GAME CRUD =====

function createGame(db, adminPin, startBal) {
  const id = uuidv4().slice(0, 8);
  db.prepare('INSERT INTO game (id, admin_pin, starting_balance) VALUES (?,?,?)').run(id, adminPin, startBal);
  const board = getBoardDefinition();
  const ins = db.prepare('INSERT INTO property (game_id,name,position,type,color_group,price,rent_0,rent_1,rent_2,rent_3,build_cost_1,build_cost_2,build_cost_3,tax_amount,subtype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const tx = db.transaction(() => {
    for (const sq of board) {
      ins.run(id, sq.name, sq.pos, sq.type, sq.color_group || null, sq.price || 0, sq.rent_0 || 0, sq.rent_1 || 0, sq.rent_2 || 0, sq.rent_3 || 0, sq.build_cost_1 || 0, sq.build_cost_2 || 0, sq.build_cost_3 || 0, sq.tax_amount || 0, sq.subtype || null);
    }
  });
  tx();
  initDecks();
  return id;
}

function addTeam(db, gameId, name) {
  const game = db.prepare('SELECT * FROM game WHERE id=?').get(gameId);
  if (!game || game.status !== 'waiting') return null;
  const teams = db.prepare('SELECT COUNT(*) as c FROM team WHERE game_id=?').get(gameId);
  const id = uuidv4().slice(0, 6);
  const code = name.toUpperCase().replace(/\s/g, '').slice(0, 4) + (teams.c + 1);
  const pin = String(Math.floor(1000 + Math.random() * 9000));
  const color = TEAM_COLORS[teams.c % TEAM_COLORS.length];
  db.prepare('INSERT INTO team (id,game_id,name,code,pin,cash,color) VALUES (?,?,?,?,?,?,?)').run(id, gameId, name, code, pin, game.starting_balance, color);
  return { id, code, pin, name, color };
}

function getGameState(db, gameId) {
  const game = db.prepare('SELECT * FROM game WHERE id=?').get(gameId);
  if (!game) return null;
  const teams = db.prepare('SELECT * FROM team WHERE game_id=? ORDER BY name').all(gameId);
  const props = db.prepare('SELECT * FROM property WHERE game_id=? ORDER BY position').all(gameId);
  const loans = db.prepare('SELECT * FROM loan WHERE game_id=? AND is_active=1').all(gameId);
  const logs = db.prepare('SELECT * FROM transaction_log WHERE game_id=? ORDER BY id DESC LIMIT 50').all(gameId);
  return { game, teams, properties: props, loans, logs };
}

// ===== EMI =====

function processEMI(db, gameId) {
  const loans = db.prepare('SELECT * FROM loan WHERE game_id=? AND is_active=1').all(gameId);
  const results = [];
  const game = db.prepare('SELECT * FROM game WHERE id=?').get(gameId);
  for (const loan of loans) {
    const team = db.prepare('SELECT * FROM team WHERE id=?').get(loan.team_id);
    if (!team || team.is_bankrupt) continue;
    const emi = loan.emi_per_round;
    if (team.cash >= emi) {
      db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(emi, team.id);
      const newRem = loan.remaining - emi;
      const newPaid = loan.rounds_paid + 1;
      if (newRem <= 0 || newPaid >= loan.total_rounds) {
        db.prepare('UPDATE loan SET remaining=0, rounds_paid=?, is_active=0 WHERE id=?').run(newPaid, loan.id);
        results.push({ teamId: team.id, teamName: team.name, amount: emi, status: 'paid_off' });
      } else {
        db.prepare('UPDATE loan SET remaining=?, rounds_paid=? WHERE id=?').run(newRem, newPaid, loan.id);
        results.push({ teamId: team.id, teamName: team.name, amount: emi, status: 'paid' });
      }
      db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(gameId, game.round, 'emi', team.id, emi, 'EMI deducted: ' + fmt(emi));
    } else {
      const penalty = Math.floor(emi * 0.1);
      db.prepare('UPDATE team SET penalty=1 WHERE id=?').run(team.id);
      db.prepare('UPDATE loan SET remaining=remaining+? WHERE id=?').run(penalty, loan.id);
      results.push({ teamId: team.id, teamName: team.name, amount: emi, status: 'failed', penalty });
      db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(gameId, game.round, 'penalty', team.id, penalty, 'EMI failed! Penalty: ' + fmt(penalty));
    }
  }
  return results;
}

// ===== DICE & MOVEMENT =====

function rollDiceForAll(db, gameId) {
  const game = db.prepare('SELECT * FROM game WHERE id=?').get(gameId);
  if (!game) return null;
  const newRound = game.round + 1;
  db.prepare('UPDATE game SET round=? WHERE id=?').run(newRound, gameId);
  const emiResults = processEMI(db, gameId);
  const teams = db.prepare('SELECT * FROM team WHERE game_id=? AND is_bankrupt=0').all(gameId);
  const rolls = [];

  for (const team of teams) {
    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const isDouble = d1 === d2;
    db.prepare('UPDATE team SET last_dice_1=?, last_dice_2=?, has_rolled=1 WHERE id=?').run(d1, d2, team.id);

    if (team.in_jail) {
      if (isDouble) {
        db.prepare('UPDATE team SET in_jail=0, jail_turns=0 WHERE id=?').run(team.id);
        const landing = moveTeam(db, gameId, team.id, d1 + d2, newRound);
        rolls.push({ teamId: team.id, teamName: team.name, d1, d2, total: d1 + d2, isDouble, landing, jailFree: true });
      } else {
        const jt = team.jail_turns + 1;
        if (jt >= 3) {
          db.prepare('UPDATE team SET in_jail=0, jail_turns=0, cash=cash-50000 WHERE id=?').run(team.id);
          db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(gameId, newRound, 'bail', team.id, 50000, 'Forced bail after 3 jail turns');
          const landing = moveTeam(db, gameId, team.id, d1 + d2, newRound);
          rolls.push({ teamId: team.id, teamName: team.name, d1, d2, total: d1 + d2, isDouble, landing, jailForced: true });
        } else {
          db.prepare('UPDATE team SET jail_turns=? WHERE id=?').run(jt, team.id);
          rolls.push({ teamId: team.id, teamName: team.name, d1, d2, total: d1 + d2, isDouble, landing: { type: 'jail_stay', msg: 'Still in jail (' + jt + '/3)' } });
        }
      }
    } else {
      const landing = moveTeam(db, gameId, team.id, d1 + d2, newRound);
      rolls.push({ teamId: team.id, teamName: team.name, d1, d2, total: d1 + d2, isDouble, landing });
    }
  }
  return { round: newRound, rolls, emiResults };
}

function moveTeam(db, gameId, teamId, steps, round) {
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  const oldPos = team.position;
  const newPos = (oldPos + steps) % 40;
  const passedGo = newPos < oldPos;
  db.prepare('UPDATE team SET position=? WHERE id=?').run(newPos, teamId);

  if (passedGo || newPos === 0) {
    db.prepare('UPDATE team SET cash=cash+200000 WHERE id=?').run(teamId);
    db.prepare('INSERT INTO transaction_log (game_id,round,type,to_id,amount,description) VALUES (?,?,?,?,?,?)').run(gameId, round, 'salary', teamId, 200000, 'Passed Charminar — Collected salary');
  }

  const prop = db.prepare('SELECT * FROM property WHERE game_id=? AND position=?').get(gameId, newPos);
  if (!prop) return { type: 'unknown', pos: newPos, msg: 'Unknown square' };

  if (prop.type === 'special') {
    if (prop.subtype === 'gotojail') {
      db.prepare('UPDATE team SET position=10, in_jail=1, jail_turns=0 WHERE id=?').run(teamId);
      db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,description) VALUES (?,?,?,?,?)').run(gameId, round, 'jail', teamId, 'Sent to GHMC Jail from ' + prop.name);
      return { type: 'gotojail', pos: 10, msg: 'Go to GHMC Jail!', passedGo };
    }
    if (prop.subtype === 'chance') return { type: 'chance', pos: newPos, msg: 'Draw a Chance card!', passedGo };
    if (prop.subtype === 'chest') return { type: 'chest', pos: newPos, msg: 'Draw a Community Chest card!', passedGo };
    if (prop.subtype === 'go') return { type: 'go', pos: newPos, msg: 'Landed on Charminar!', passedGo };
    if (prop.subtype === 'jail') return { type: 'visiting', pos: newPos, msg: 'Just visiting GHMC Jail', passedGo };
    if (prop.subtype === 'parking') return { type: 'parking', pos: newPos, msg: 'Free Parking at Hussain Sagar', passedGo };
    return { type: 'special', pos: newPos, msg: prop.name, passedGo };
  }

  if (prop.type === 'tax') {
    db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(prop.tax_amount, teamId);
    db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(gameId, round, 'tax', teamId, prop.tax_amount, prop.name + ': Paid ' + fmt(prop.tax_amount));
    return { type: 'tax', pos: newPos, amount: prop.tax_amount, msg: prop.name + ' — Paid ' + fmt(prop.tax_amount), passedGo };
  }

  if (prop.type === 'color' || prop.type === 'station') {
    if (!prop.owner_id) {
      return { type: 'unowned', pos: newPos, propId: prop.id, propName: prop.name, price: prop.price, msg: prop.name + ' is available for ' + fmt(prop.price) + '!', passedGo };
    }
    if (prop.owner_id === teamId) {
      return { type: 'own_property', pos: newPos, msg: 'Your property: ' + prop.name, passedGo };
    }
    if (!prop.is_mortgaged) {
      const rent = calcRent(db, prop, gameId);
      if (rent > 0) {
        db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(rent, teamId);
        db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(rent, prop.owner_id);
        const owner = db.prepare('SELECT name FROM team WHERE id=?').get(prop.owner_id);
        db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,to_id,amount,description) VALUES (?,?,?,?,?,?,?)').run(gameId, round, 'rent', teamId, prop.owner_id, rent, 'Rent on ' + prop.name + ': ' + fmt(rent) + ' to ' + (owner ? owner.name : '?'));
        return { type: 'rent', pos: newPos, amount: rent, ownerName: owner ? owner.name : '?', propName: prop.name, msg: 'Paid ' + fmt(rent) + ' rent to ' + (owner ? owner.name : '?'), passedGo };
      }
    }
    return { type: 'mortgaged_prop', pos: newPos, msg: prop.name + ' is mortgaged — no rent', passedGo };
  }

  return { type: 'other', pos: newPos, msg: prop.name, passedGo };
}

// ===== PROPERTY ACTIONS =====

function getStationRent(db, gameId, ownerId) {
  const count = db.prepare("SELECT COUNT(*) as c FROM property WHERE game_id=? AND owner_id=? AND type='station' AND is_mortgaged=0").get(gameId, ownerId);
  return STATION_RENTS[count.c] || 0;
}

function hasMonopoly(db, gameId, ownerId, colorGroup) {
  const total = db.prepare("SELECT COUNT(*) as c FROM property WHERE game_id=? AND color_group=? AND type='color'").get(gameId, colorGroup);
  const owned = db.prepare("SELECT COUNT(*) as c FROM property WHERE game_id=? AND color_group=? AND owner_id=? AND type='color'").get(gameId, colorGroup, ownerId);
  return total.c > 0 && total.c === owned.c;
}

function calcRent(db, prop, gameId) {
  if (prop.is_mortgaged || !prop.owner_id) return 0;
  if (prop.type === 'station') return getStationRent(db, gameId, prop.owner_id);
  if (prop.type !== 'color') return 0;
  if (prop.building_level > 0) return prop['rent_' + prop.building_level] || 0;
  return hasMonopoly(db, gameId, prop.owner_id, prop.color_group) ? prop.rent_0 * 2 : prop.rent_0;
}

function buyProperty(db, teamId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (!prop || !team || prop.owner_id || team.is_bankrupt || team.penalty) return { ok: false, msg: 'Cannot buy' };
  if (team.cash < prop.price) return { ok: false, msg: 'Not enough cash' };
  db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(prop.price, teamId);
  db.prepare('UPDATE property SET owner_id=? WHERE id=?').run(teamId, propertyId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(team.game_id, 0, 'buy', teamId, prop.price, 'Bought ' + prop.name);
  return { ok: true, msg: 'Bought ' + prop.name + ' for ' + fmt(prop.price) };
}

function payRent(db, payerId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  if (!prop || !prop.owner_id || prop.owner_id === payerId || prop.is_mortgaged) return { ok: false, amount: 0 };
  const rent = calcRent(db, prop, prop.game_id);
  if (rent <= 0) return { ok: false, amount: 0 };
  db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(rent, payerId);
  db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(rent, prop.owner_id);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,to_id,amount,description) VALUES (?,?,?,?,?,?,?)').run(prop.game_id, 0, 'rent', payerId, prop.owner_id, rent, 'Rent on ' + prop.name + ': ' + fmt(rent));
  return { ok: true, amount: rent, to: prop.owner_id };
}

function buildOnProperty(db, teamId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (!prop || !team || prop.owner_id !== teamId || prop.type !== 'color') return { ok: false, msg: 'Cannot build' };
  if (team.penalty) return { ok: false, msg: 'Clear penalty first' };
  if (!hasMonopoly(db, prop.game_id, teamId, prop.color_group)) return { ok: false, msg: 'Need full color group' };
  if (prop.building_level >= 3) return { ok: false, msg: 'Max level reached' };
  const groupProps = db.prepare("SELECT * FROM property WHERE game_id=? AND color_group=? AND owner_id=?").all(prop.game_id, prop.color_group, teamId);
  const minLevel = Math.min(...groupProps.map(p => p.building_level));
  if (prop.building_level > minLevel) return { ok: false, msg: 'Build evenly across group' };
  const nextLevel = prop.building_level + 1;
  const cost = prop['build_cost_' + nextLevel];
  if (team.cash < cost) return { ok: false, msg: 'Not enough cash' };
  const names = ['Plot', 'Apartment', 'Gated Community', 'Tech Park'];
  db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(cost, teamId);
  db.prepare('UPDATE property SET building_level=? WHERE id=?').run(nextLevel, propertyId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(prop.game_id, 0, 'build', teamId, cost, 'Built ' + names[nextLevel] + ' on ' + prop.name);
  return { ok: true, msg: 'Built ' + names[nextLevel] + ' on ' + prop.name };
}

function sellBuilding(db, teamId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  if (!prop || prop.owner_id !== teamId || prop.building_level <= 0) return { ok: false, msg: 'Nothing to sell' };
  const cost = prop['build_cost_' + prop.building_level];
  const refund = Math.floor(cost / 2);
  db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(refund, teamId);
  db.prepare('UPDATE property SET building_level=building_level-1 WHERE id=?').run(propertyId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,to_id,amount,description) VALUES (?,?,?,?,?,?)').run(prop.game_id, 0, 'sell_building', teamId, refund, 'Sold building on ' + prop.name);
  return { ok: true, msg: 'Sold for ' + fmt(refund) };
}

// ===== LOANS =====

function takeLoan(db, teamId, slabIndex) {
  const slab = LOAN_SLABS[slabIndex];
  if (!slab) return { ok: false, msg: 'Invalid loan' };
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (!team || team.is_bankrupt) return { ok: false, msg: 'Cannot take loan' };
  const total = Math.floor(slab.principal * (1 + slab.interest));
  const emi = Math.floor(total / slab.rounds);
  const id = uuidv4().slice(0, 8);
  db.prepare('INSERT INTO loan (id,game_id,team_id,principal,total_repayable,emi_per_round,total_rounds,remaining) VALUES (?,?,?,?,?,?,?,?)').run(id, team.game_id, teamId, slab.principal, total, emi, slab.rounds, total);
  db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(slab.principal, teamId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,to_id,amount,description) VALUES (?,?,?,?,?,?)').run(team.game_id, 0, 'loan', teamId, slab.principal, 'Loan: ' + fmt(slab.principal) + ', EMI: ' + fmt(emi) + '/round');
  return { ok: true, msg: 'Loan of ' + fmt(slab.principal) + ' approved' };
}

function repayLoan(db, teamId, loanId) {
  const loan = db.prepare('SELECT * FROM loan WHERE id=? AND team_id=? AND is_active=1').get(loanId, teamId);
  if (!loan) return { ok: false, msg: 'Loan not found' };
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (team.cash < loan.remaining) return { ok: false, msg: 'Not enough cash' };
  db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(loan.remaining, teamId);
  db.prepare('UPDATE loan SET remaining=0, is_active=0 WHERE id=?').run(loanId);
  const activeLoans = db.prepare('SELECT COUNT(*) as c FROM loan WHERE team_id=? AND is_active=1').get(teamId);
  if (activeLoans.c === 0) db.prepare('UPDATE team SET penalty=0 WHERE id=?').run(teamId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(team.game_id, 0, 'repay', teamId, loan.remaining, 'Loan fully repaid');
  return { ok: true, msg: 'Loan fully repaid' };
}

// ===== MORTGAGE =====

function mortgageProperty(db, teamId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  if (!prop || prop.owner_id !== teamId || prop.is_mortgaged || prop.building_level > 0) return { ok: false, msg: 'Cannot mortgage' };
  const value = Math.floor(prop.price / 2);
  db.prepare('UPDATE property SET is_mortgaged=1 WHERE id=?').run(propertyId);
  db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(value, teamId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,to_id,amount,description) VALUES (?,?,?,?,?,?)').run(prop.game_id, 0, 'mortgage', teamId, value, 'Mortgaged ' + prop.name);
  return { ok: true, msg: 'Mortgaged for ' + fmt(value) };
}

function unmortgageProperty(db, teamId, propertyId) {
  const prop = db.prepare('SELECT * FROM property WHERE id=?').get(propertyId);
  if (!prop || prop.owner_id !== teamId || !prop.is_mortgaged) return { ok: false, msg: 'Not mortgaged' };
  const cost = Math.floor(prop.price * 0.55);
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (team.cash < cost) return { ok: false, msg: 'Not enough cash' };
  db.prepare('UPDATE property SET is_mortgaged=0 WHERE id=?').run(propertyId);
  db.prepare('UPDATE team SET cash=cash-? WHERE id=?').run(cost, teamId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(prop.game_id, 0, 'unmortgage', teamId, cost, 'Unmortgaged ' + prop.name);
  return { ok: true, msg: 'Unmortgaged for ' + fmt(cost) };
}

// ===== ADMIN =====

function adjustFunds(db, teamId, amount, reason) {
  const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
  if (!team) return { ok: false };
  db.prepare('UPDATE team SET cash=cash+? WHERE id=?').run(amount, teamId);
  db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,to_id,amount,description) VALUES (?,?,?,?,?,?,?)').run(team.game_id, 0, 'admin', amount < 0 ? teamId : null, amount > 0 ? teamId : null, Math.abs(amount), reason || 'Admin adjustment');
  return { ok: true };
}

function getLeaderboard(db, gameId) {
  const teams = db.prepare('SELECT * FROM team WHERE game_id=? AND is_bankrupt=0 ORDER BY name').all(gameId);
  return teams.map(t => {
    const props = db.prepare('SELECT * FROM property WHERE game_id=? AND owner_id=?').all(gameId, t.id);
    let assetValue = 0;
    for (const p of props) {
      assetValue += p.is_mortgaged ? 0 : p.price;
      for (let l = 1; l <= p.building_level; l++) assetValue += p['build_cost_' + l];
    }
    const totalDebt = db.prepare('SELECT COALESCE(SUM(remaining),0) as s FROM loan WHERE team_id=? AND is_active=1').get(t.id).s;
    const netWorth = t.cash + assetValue - totalDebt;
    const propCount = props.length;
    const loanCount = db.prepare('SELECT COUNT(*) as c FROM loan WHERE team_id=? AND is_active=1').get(t.id).c;
    return { ...t, netWorth, propertyCount: propCount, loanCount };
  }).sort((a, b) => b.netWorth - a.netWorth);
}

module.exports = {
  createGame, addTeam, getGameState, rollDiceForAll, buyProperty, payRent,
  buildOnProperty, sellBuilding, takeLoan, repayLoan, mortgageProperty,
  unmortgageProperty, adjustFunds, getLeaderboard, calcRent, hasMonopoly,
  drawChance, drawChest, initDecks, fmt, LOAN_SLABS
};
