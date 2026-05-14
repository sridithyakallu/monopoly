// board.js — Renders the visual Monopoly board grid
function posToGrid(pos) {
  if (pos <= 10) return { col: pos + 1, row: 11 };
  if (pos <= 19) return { col: 11, row: 11 - (pos - 10) };
  if (pos === 20) return { col: 11, row: 1 };
  if (pos <= 29) return { col: 11 - (pos - 20), row: 1 };
  if (pos === 30) return { col: 1, row: 1 };
  if (pos <= 39) return { col: 1, row: 1 + (pos - 30) };
  return { col: 1, row: 1 };
}

var CORNER_DATA = {
  0:  { icon: '\ud83d\udd4c', label: 'Charminar', sub: 'GO \u00b7 Collect \u20b92L' },
  10: { icon: '\ud83d\udd12', label: 'GHMC', sub: 'Jail / Visiting' },
  20: { icon: '\u2708\ufe0f', label: 'RGIA', sub: 'Airport' },
  30: { icon: '\u26f2', label: 'Hussain Sagar', sub: 'Free Parking' }
};

function boardFmt(n) {
  if (!n && n !== 0) return '\u20b90';
  var abs = Math.abs(n), sign = n < 0 ? '-' : '';
  if (abs >= 100000) return sign + '\u20b9' + (abs / 100000).toFixed(1) + 'L';
  if (abs >= 1000) return sign + '\u20b9' + (abs / 1000).toFixed(0) + 'K';
  return sign + '\u20b9' + abs;
}

function renderBoard(containerId, properties, teams, myTeamId) {
  var container = document.getElementById(containerId);
  if (!container) return;
  var html = '';

  for (var pos = 0; pos < 40; pos++) {
    var g = posToGrid(pos);
    var prop = null;
    for (var i = 0; i < properties.length; i++) {
      if (properties[i].position === pos) { prop = properties[i]; break; }
    }
    if (!prop) continue;
    var isCorner = (pos === 0 || pos === 10 || pos === 20 || pos === 30);
    var teamsHere = [];
    for (var j = 0; j < teams.length; j++) {
      if (teams[j].position === pos && !teams[j].is_bankrupt) teamsHere.push(teams[j]);
    }
    var myTeamObj = null;
    for (var k = 0; k < teams.length; k++) {
      if (teams[k].id === myTeamId) { myTeamObj = teams[k]; break; }
    }
    var isMyPos = myTeamObj && myTeamObj.position === pos;
    var isBuyable = (prop.type === 'color' || prop.type === 'station');
    var isUnowned = isBuyable && !prop.owner_id;
    var owner = null;
    if (prop.owner_id) {
      for (var m = 0; m < teams.length; m++) {
        if (teams[m].id === prop.owner_id) { owner = teams[m]; break; }
      }
    }

    var classes = 'sq';
    if (isCorner) classes += ' corner';
    if (prop.subtype === 'chance') classes += ' chance';
    if (prop.subtype === 'chest') classes += ' chest';
    if (prop.type === 'tax') classes += ' tax';
    if (prop.type === 'station') classes += ' rail';
    if (prop.type === 'special' && !isCorner) classes += ' special';
    if (isMyPos) classes += ' my-pos';
    if (isUnowned && isMyPos) classes += ' buyable';
    if (prop.is_mortgaged) classes += ' mortgaged';

    var style = 'grid-column:' + g.col + ';grid-row:' + g.row + ';';
    var tokensHtml = renderTokens(teamsHere);

    if (isCorner) {
      var cd = CORNER_DATA[pos];
      html += '<div class="' + classes + '" style="' + style + '" data-pos="' + pos + '">' +
        '<div class="corner-icon">' + cd.icon + '</div><div>' + cd.label + '</div><div class="corner-sub">' + cd.sub + '</div>' + tokensHtml + '</div>';
    } else if (prop.type === 'color') {
      html += '<div class="' + classes + '" style="' + style + '" data-pos="' + pos + '" data-id="' + prop.id + '" onclick="onSquareClick(' + prop.id + ',' + pos + ')">' +
        '<div class="pip pip-' + prop.color_group + '"></div>' + renderBuildings(prop.building_level) +
        '<div class="sq-name">' + prop.name + '</div><div class="sq-price">' + boardFmt(prop.price) + '</div>' +
        (owner ? '<div class="owner-bar" style="background:' + owner.color + '"></div>' : '') + tokensHtml + '</div>';
    } else if (prop.type === 'station') {
      html += '<div class="' + classes + '" style="' + style + '" data-pos="' + pos + '" data-id="' + prop.id + '" onclick="onSquareClick(' + prop.id + ',' + pos + ')">' +
        '<div class="sq-name">\ud83d\ude89 ' + prop.name + '</div><div class="sq-price">' + boardFmt(prop.price) + '</div>' +
        (owner ? '<div class="owner-bar" style="background:' + owner.color + '"></div>' : '') + tokensHtml + '</div>';
    } else if (prop.type === 'tax') {
      html += '<div class="' + classes + '" style="' + style + '" data-pos="' + pos + '">' +
        '<div>\ud83d\udcb0</div><div class="sq-name">' + prop.name + '</div><div class="sq-price">' + boardFmt(prop.tax_amount) + '</div>' + tokensHtml + '</div>';
    } else {
      var icon = prop.subtype === 'chance' ? '\ud83c\udfb4' : prop.subtype === 'chest' ? '\ud83d\udcdc' : '\u2b50';
      html += '<div class="' + classes + '" style="' + style + '" data-pos="' + pos + '">' +
        '<div>' + icon + '</div><div class="sq-name">' + prop.name + '</div>' + tokensHtml + '</div>';
    }
  }

  html += '<div class="board-center"><div class="center-title">HYDERABAD</div><div class="center-sub">City of Pearls</div></div>';
  container.innerHTML = html;
}

function renderTokens(teamsHere) {
  if (!teamsHere.length) return '';
  var out = '<div class="tokens">';
  for (var i = 0; i < teamsHere.length; i++) {
    out += '<div class="token" style="background:' + teamsHere[i].color + '" title="' + teamsHere[i].name + '"></div>';
  }
  return out + '</div>';
}

function renderBuildings(level) {
  if (level <= 0) return '';
  if (level >= 3) return '<div class="bldg-dots"><div class="bldg-dot tp"></div></div>';
  var dots = '';
  for (var i = 0; i < level; i++) dots += '<div class="bldg-dot"></div>';
  return '<div class="bldg-dots">' + dots + '</div>';
}
