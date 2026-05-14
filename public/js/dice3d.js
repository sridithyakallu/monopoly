// dice3d.js — Builds and animates 3D dice
function buildDiceCube(id) {
  var faces = '';
  for (var f = 1; f <= 6; f++) {
    var pips = '';
    for (var p = 0; p < f; p++) pips += '<div class="pip"></div>';
    faces += '<div class="dice-face face-' + f + '">' + pips + '</div>';
  }
  return '<div class="dice-scene"><div class="dice-cube" id="' + id + '">' + faces + '</div><div class="dice-shadow"></div></div>';
}

var FACE_ROTATIONS = {
  1: 'rotateX(0deg) rotateY(0deg)',
  2: 'rotateX(0deg) rotateY(180deg)',
  3: 'rotateX(0deg) rotateY(-90deg)',
  4: 'rotateX(0deg) rotateY(90deg)',
  5: 'rotateX(90deg) rotateY(0deg)',
  6: 'rotateX(-90deg) rotateY(0deg)'
};

function rollDice3D(cubeId, value, duration) {
  var cube = document.getElementById(cubeId);
  if (!cube) return;
  duration = duration || 1200;
  cube.style.animation = 'diceRoll ' + (duration / 1000) + 's ease-out';
  setTimeout(function () {
    cube.style.animation = 'none';
    var finalRot = FACE_ROTATIONS[value] || FACE_ROTATIONS[1];
    cube.style.setProperty('--final', finalRot);
    cube.style.transform = finalRot;
    cube.style.animation = 'diceBounce 0.3s ease';
  }, duration);
}
