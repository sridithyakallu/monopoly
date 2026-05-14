const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { initDB } = require('./db');
const game = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const db = initDB();

app.use(express.json());
app.use(express.static('public'));

// ===== REST API =====

app.post('/api/game', (req, res) => {
  try {
    const { adminPin, startingBalance } = req.body;
    if (!adminPin) return res.status(400).json({ error: 'Admin PIN required' });
    const gameId = game.createGame(db, adminPin, startingBalance || 1500000);
    res.json({ gameId });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/game/:id/team', (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: 'Team name required' });
    const team = game.addTeam(db, req.params.id, name);
    if (!team) return res.status(400).json({ error: 'Cannot add team' });
    io.to(req.params.id).emit('state_update', game.getGameState(db, req.params.id));
    res.json(team);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/game/:id', (req, res) => {
  const state = game.getGameState(db, req.params.id);
  if (!state) return res.status(404).json({ error: 'Game not found' });
  res.json(state);
});

// ===== SOCKET.IO =====

io.on('connection', (socket) => {
  socket.on('join_game', (gameId) => { socket.join(gameId); socket.gameId = gameId; });
  socket.on('join_team', ({ gameId, teamId }) => { socket.join(gameId); socket.gameId = gameId; socket.teamId = teamId; });

  socket.on('roll_all', ({ gameId, adminPin }) => {
    const state = game.getGameState(db, gameId);
    if (!state || state.game.admin_pin !== adminPin) return socket.emit('error_msg', 'Invalid admin');
    const result = game.rollDiceForAll(db, gameId);
    if (result) {
      io.to(gameId).emit('dice_rolled', result);
      io.to(gameId).emit('state_update', game.getGameState(db, gameId));
    }
  });

  socket.on('buy_property', ({ teamId, propertyId }) => {
    const r = game.buyProperty(db, teamId, propertyId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('pay_rent', ({ teamId, propertyId }) => {
    const r = game.payRent(db, teamId, propertyId);
    socket.emit('action_result', { ok: r.ok, msg: r.ok ? 'Rent paid' : 'Cannot pay rent' });
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('build', ({ teamId, propertyId }) => {
    const r = game.buildOnProperty(db, teamId, propertyId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('sell_building', ({ teamId, propertyId }) => {
    const r = game.sellBuilding(db, teamId, propertyId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('take_loan', ({ teamId, slabIndex }) => {
    const r = game.takeLoan(db, teamId, slabIndex);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('repay_loan', ({ teamId, loanId }) => {
    const r = game.repayLoan(db, teamId, loanId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('mortgage', ({ teamId, propertyId }) => {
    const r = game.mortgageProperty(db, teamId, propertyId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('unmortgage', ({ teamId, propertyId }) => {
    const r = game.unmortgageProperty(db, teamId, propertyId);
    socket.emit('action_result', r);
    if (r.ok && socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('adjust_funds', ({ gameId, adminPin, teamId, amount, reason }) => {
    const state = game.getGameState(db, gameId);
    if (!state || state.game.admin_pin !== adminPin) return socket.emit('error_msg', 'Invalid admin');
    const r = game.adjustFunds(db, teamId, amount, reason);
    if (r.ok) io.to(gameId).emit('state_update', game.getGameState(db, gameId));
  });

  socket.on('draw_card', ({ gameId, type }) => {
    const card = type === 'chance' ? game.drawChance() : game.drawChest();
    io.to(gameId).emit('card_drawn', { type, card });
  });

  socket.on('apply_card', ({ gameId, adminPin, teamId, card }) => {
    const state = game.getGameState(db, gameId);
    if (!state || state.game.admin_pin !== adminPin) return;
    if (card.action === 'collect') game.adjustFunds(db, teamId, card.amount, card.text);
    else if (card.action === 'pay') game.adjustFunds(db, teamId, -card.amount, card.text);
    else if (card.action === 'go_to_jail') {
      db.prepare('UPDATE team SET position=10, in_jail=1, jail_turns=0 WHERE id=?').run(teamId);
    } else if (card.action === 'get_out_of_jail_free') {
      db.prepare('UPDATE team SET get_out_of_jail_cards=get_out_of_jail_cards+1 WHERE id=?').run(teamId);
    }
    io.to(gameId).emit('state_update', game.getGameState(db, gameId));
    io.to(gameId).emit('action_result', { ok: true, msg: 'Card applied: ' + card.text });
  });

  socket.on('pay_bail', ({ teamId }) => {
    const team = db.prepare('SELECT * FROM team WHERE id=?').get(teamId);
    if (!team || !team.in_jail) return;
    if (team.cash < 50000) return socket.emit('action_result', { ok: false, msg: 'Need 50K for bail' });
    db.prepare('UPDATE team SET cash=cash-50000, in_jail=0, jail_turns=0 WHERE id=?').run(teamId);
    db.prepare('INSERT INTO transaction_log (game_id,round,type,from_id,amount,description) VALUES (?,?,?,?,?,?)').run(team.game_id, 0, 'bail', teamId, 50000, 'Paid bail');
    socket.emit('action_result', { ok: true, msg: 'Bail paid! You are free.' });
    if (socket.gameId) io.to(socket.gameId).emit('state_update', game.getGameState(db, socket.gameId));
  });

  socket.on('request_state', ({ gameId }) => {
    const s = game.getGameState(db, gameId);
    if (s) socket.emit('state_update', s);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Hyderabad Monopoly running on http://localhost:' + PORT));
