const Database = require('better-sqlite3');
const fs = require('fs');
const os = require('os');
const path = require('path');

function getDBPath() {
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  if (process.env.VERCEL) return path.join(os.tmpdir(), 'monopoly.db');
  return path.join(__dirname, 'monopoly.db');
}

function initDB() {
  const DB_PATH = getDBPath();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS game (
      id TEXT PRIMARY KEY, round INTEGER DEFAULT 0, status TEXT DEFAULT 'waiting',
      admin_pin TEXT NOT NULL, starting_balance INTEGER DEFAULT 1500000,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS team (
      id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES game(id),
      name TEXT NOT NULL, code TEXT NOT NULL, pin TEXT NOT NULL,
      cash INTEGER DEFAULT 1500000, position INTEGER DEFAULT 0,
      in_jail INTEGER DEFAULT 0, jail_turns INTEGER DEFAULT 0,
      get_out_of_jail_cards INTEGER DEFAULT 0, is_bankrupt INTEGER DEFAULT 0,
      doubles_streak INTEGER DEFAULT 0, last_dice_1 INTEGER DEFAULT 0,
      last_dice_2 INTEGER DEFAULT 0, has_rolled INTEGER DEFAULT 0,
      color TEXT DEFAULT '#4fc3f7', penalty INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS property (
      id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT NOT NULL REFERENCES game(id),
      name TEXT NOT NULL, position INTEGER NOT NULL, type TEXT NOT NULL,
      color_group TEXT, price INTEGER DEFAULT 0,
      rent_0 INTEGER DEFAULT 0, rent_1 INTEGER DEFAULT 0, rent_2 INTEGER DEFAULT 0, rent_3 INTEGER DEFAULT 0,
      build_cost_1 INTEGER DEFAULT 0, build_cost_2 INTEGER DEFAULT 0, build_cost_3 INTEGER DEFAULT 0,
      owner_id TEXT REFERENCES team(id), building_level INTEGER DEFAULT 0,
      is_mortgaged INTEGER DEFAULT 0, tax_amount INTEGER DEFAULT 0, subtype TEXT
    );
    CREATE TABLE IF NOT EXISTS loan (
      id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES game(id),
      team_id TEXT NOT NULL REFERENCES team(id),
      principal INTEGER NOT NULL, total_repayable INTEGER NOT NULL,
      emi_per_round INTEGER NOT NULL, total_rounds INTEGER NOT NULL,
      rounds_paid INTEGER DEFAULT 0, remaining INTEGER NOT NULL,
      is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS transaction_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT NOT NULL,
      round INTEGER, type TEXT NOT NULL, from_id TEXT, to_id TEXT,
      amount INTEGER, description TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  return db;
}

function getBoardDefinition() {
  return [
    { pos:0, name:'Charminar (Go)', type:'special', subtype:'go' },
    { pos:1, name:'Mir Alam Mandi', type:'color', color_group:'brown', price:120000, rent_0:6000, rent_1:30000, rent_2:90000, rent_3:250000, build_cost_1:50000, build_cost_2:100000, build_cost_3:200000 },
    { pos:2, name:'Community Chest', type:'special', subtype:'chest' },
    { pos:3, name:'Nampally Market', type:'color', color_group:'brown', price:150000, rent_0:8000, rent_1:40000, rent_2:120000, rent_3:350000, build_cost_1:50000, build_cost_2:100000, build_cost_3:200000 },
    { pos:4, name:'Metro Tax', type:'tax', tax_amount:20000 },
    { pos:5, name:'MGBS Bus Depot', type:'station', price:200000 },
    { pos:6, name:'Malakpet', type:'color', color_group:'lblue', price:220000, rent_0:12000, rent_1:60000, rent_2:180000, rent_3:500000, build_cost_1:100000, build_cost_2:150000, build_cost_3:300000 },
    { pos:7, name:'Chance', type:'special', subtype:'chance' },
    { pos:8, name:'LB Nagar', type:'color', color_group:'lblue', price:240000, rent_0:16000, rent_1:80000, rent_2:200000, rent_3:550000, build_cost_1:100000, build_cost_2:150000, build_cost_3:300000 },
    { pos:9, name:'Dilsukhnagar', type:'color', color_group:'lblue', price:260000, rent_0:20000, rent_1:100000, rent_2:300000, rent_3:750000, build_cost_1:100000, build_cost_2:150000, build_cost_3:300000 },
    { pos:10, name:'GHMC (Jail)', type:'special', subtype:'jail' },
    { pos:11, name:'Kukatpally', type:'color', color_group:'pink', price:400000, rent_0:28000, rent_1:150000, rent_2:450000, rent_3:1200000, build_cost_1:150000, build_cost_2:200000, build_cost_3:400000 },
    { pos:12, name:'Community Chest', type:'special', subtype:'chest' },
    { pos:13, name:'KPHB Colony', type:'color', color_group:'pink', price:320000, rent_0:24000, rent_1:120000, rent_2:360000, rent_3:1000000, build_cost_1:150000, build_cost_2:200000, build_cost_3:400000 },
    { pos:14, name:'Miyapur', type:'color', color_group:'pink', price:350000, rent_0:26000, rent_1:130000, rent_2:390000, rent_3:1100000, build_cost_1:150000, build_cost_2:200000, build_cost_3:400000 },
    { pos:15, name:'Lingampally Stn', type:'station', price:200000 },
    { pos:16, name:'Nanakramguda', type:'color', color_group:'orange', price:550000, rent_0:36000, rent_1:180000, rent_2:500000, rent_3:1500000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:17, name:'Chance', type:'special', subtype:'chance' },
    { pos:18, name:'Kondapur', type:'color', color_group:'orange', price:600000, rent_0:40000, rent_1:200000, rent_2:550000, rent_3:1700000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:19, name:'Gachibowli', type:'color', color_group:'orange', price:650000, rent_0:44000, rent_1:220000, rent_2:600000, rent_3:2000000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:20, name:'RGIA Airport', type:'special', subtype:'gotojail' },
    { pos:21, name:'Hitec City', type:'color', color_group:'red', price:800000, rent_0:52000, rent_1:260000, rent_2:780000, rent_3:2600000, build_cost_1:250000, build_cost_2:350000, build_cost_3:600000 },
    { pos:22, name:'Cyber Towers', type:'color', color_group:'red', price:850000, rent_0:56000, rent_1:280000, rent_2:850000, rent_3:2800000, build_cost_1:250000, build_cost_2:350000, build_cost_3:600000 },
    { pos:23, name:'Community Chest', type:'special', subtype:'chest' },
    { pos:24, name:'Financial District', type:'color', color_group:'red', price:900000, rent_0:60000, rent_1:300000, rent_2:900000, rent_3:3000000, build_cost_1:250000, build_cost_2:350000, build_cost_3:600000 },
    { pos:25, name:'GST Office', type:'tax', tax_amount:40000 },
    { pos:26, name:'Secunderabad Stn', type:'station', price:200000 },
    { pos:27, name:'Banjara Hills', type:'color', color_group:'yellow', price:700000, rent_0:46000, rent_1:230000, rent_2:700000, rent_3:2300000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:28, name:'Chance', type:'special', subtype:'chance' },
    { pos:29, name:'Jubilee Hills', type:'color', color_group:'yellow', price:750000, rent_0:50000, rent_1:250000, rent_2:750000, rent_3:2550000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:30, name:'Hussain Sagar', type:'special', subtype:'parking' },
    { pos:31, name:'Somajiguda', type:'color', color_group:'yellow', price:650000, rent_0:42000, rent_1:210000, rent_2:650000, rent_3:2100000, build_cost_1:200000, build_cost_2:300000, build_cost_3:500000 },
    { pos:32, name:'Chance', type:'special', subtype:'chance' },
    { pos:33, name:'Panjagutta', type:'color', color_group:'green', price:520000, rent_0:34000, rent_1:170000, rent_2:475000, rent_3:1450000, build_cost_1:180000, build_cost_2:250000, build_cost_3:450000 },
    { pos:34, name:'Ameerpet', type:'color', color_group:'green', price:550000, rent_0:36000, rent_1:180000, rent_2:500000, rent_3:1500000, build_cost_1:180000, build_cost_2:250000, build_cost_3:450000 },
    { pos:35, name:'Nampally Stn', type:'station', price:200000 },
    { pos:36, name:'Begumpet', type:'color', color_group:'green', price:580000, rent_0:38000, rent_1:190000, rent_2:525000, rent_3:1550000, build_cost_1:180000, build_cost_2:250000, build_cost_3:450000 },
    { pos:37, name:'Community Chest', type:'special', subtype:'chest' },
    { pos:38, name:'Laad Bazaar', type:'color', color_group:'brown', price:130000, rent_0:6000, rent_1:30000, rent_2:80000, rent_3:280000, build_cost_1:50000, build_cost_2:100000, build_cost_3:200000 },
    { pos:39, name:'Go to GHMC', type:'special', subtype:'gotojail' },
  ];
}

function getChanceCards() {
  return [
    { text:'GHMC Notice — Go directly to GHMC Jail.', action:'go_to_jail' },
    { text:'IT Startup Exit — Collect 3L from the bank!', action:'collect', amount:300000 },
    { text:'Traffic Challan — Pay 15K fine.', action:'pay', amount:15000 },
    { text:'Property Appreciation — Collect 1.5L.', action:'collect', amount:150000 },
    { text:'Road widening tax — Pay 50K.', action:'pay', amount:50000 },
    { text:'Municipal donation — Pay each team 50K.', action:'pay_each', amount:50000 },
    { text:'Building permit approved — Collect 1L.', action:'collect', amount:100000 },
    { text:'Pothole damage — Pay 40K.', action:'pay', amount:40000 },
    { text:'Get Out of GHMC Free card.', action:'get_out_of_jail_free' },
  ];
}

function getCommunityChestCards() {
  return [
    { text:'Biryani Festival Bonus — Collect 10K from each team!', action:'collect_each', amount:10000 },
    { text:'IT Boom Dividend — Collect 2L.', action:'collect', amount:200000 },
    { text:'Get Out of GHMC Free card.', action:'get_out_of_jail_free' },
    { text:'Telangana Govt Scheme — Collect 50K.', action:'collect', amount:50000 },
    { text:'Apollo Hospital Bill — Pay 30K.', action:'pay', amount:30000 },
    { text:'Heritage conservation fine — Pay 1L.', action:'pay', amount:100000 },
    { text:'Pearl necklace sale — Collect 45K.', action:'collect', amount:45000 },
    { text:'Go directly to GHMC Jail.', action:'go_to_jail' },
    { text:'Tax refund — Collect 20K.', action:'collect', amount:20000 },
    { text:'Golconda treasure find — Collect 75K.', action:'collect', amount:75000 },
  ];
}

module.exports = { initDB, getBoardDefinition, getChanceCards, getCommunityChestCards };
