const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayMessage = document.getElementById("overlayMessage");
const overlayNotice = document.getElementById("overlayNotice");
const startButton = document.getElementById("startButton");
const micModeButton = document.getElementById("micModeButton");
const scoreValue = document.getElementById("scoreValue");
const bestScoreValue = document.getElementById("bestScoreValue");
const inputModeValue = document.getElementById("inputModeValue");
const meterValue = document.getElementById("meterValue");
const meterFill = document.getElementById("meterFill");
const meterThreshold = document.getElementById("meterThreshold");

const SHOW_DEBUG_HITBOXES = false;

const STORAGE_KEY = "boongboong-live-best-score";
const MIC_GUIDE_MESSAGE = "식케이의 호흡을 대신 책임지려면 마이크 권한이 필요합니다.";
const MIC_FAIL_MESSAGE = "마이크가 막혔습니다. 비상 붕붕 3회 체제로 전환합니다.";

const faceImage = new Image();
let faceImageReady = false;

faceImage.addEventListener("load", () => {
  faceImageReady = true;
});

faceImage.addEventListener("error", () => {
  faceImageReady = false;
});

faceImage.src = "./assets/images/sik-k.png";

const config = {
  gravity: 0.38,
  flapVelocity: -6.9,
  pipeSpeed: 2.22,
  pipeWidth: 92,
  pipeGap: 212,
  minPipeGap: 164,
  pipeSpawnInterval: 1820,
  minPipeSpawnInterval: 1520,
  ceilingPadding: 8,
  micThreshold: 0.06,
  micBoostCooldown: 95,
  micSmoothingRise: 0.48,
  micSmoothingFall: 0.16,
  micInputGain: 2.8,
  micNoisePadding: 0.008,
  micNoiseFloorFollowDown: 0.18,
  micNoiseFloorFollowUp: 0.002,
  micNoiseFloorLockMargin: 0.02,
  emergencyFlapsMax: 3,
  wingFlapBaseSpeed: 0.012,
  wingFlapBoostSpeed: 0.032,
  gameOverSpinSpeed: 0.12,
  pipeSpeedIncreasePerPoint: 0.032,
  maxPipeSpeedBonus: 0.28,
  pipeSpawnIntervalDecreasePerPoint: 28,
  pipeGapTightenPerPoint: 4
};

const state = {
  gameStatus: "idle",
  pendingAction: "mode-select",
  controlMode: null,
  score: 0,
  bestScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
  lastTime: 0,
  spawnTimer: 0,
  pipes: [],
  microphoneLevel: 0,
  microphoneNoiseFloor: 0,
  lastMicFlapAt: 0,
  micPermissionDenied: false,
  emergencyFlapsRemaining: config.emergencyFlapsMax,
  player: {
    x: 118,
    y: canvas.height * 0.42,
    velocityY: 0,
    radius: 25,
    rotation: 0,
    spinVelocity: 0,
    wingPhase: 0
  }
};

let animationFrameId;
let audioContext = null;
let analyserNode = null;
let microphoneStream = null;
let microphoneSource = null;
let microphoneData = null;

bestScoreValue.textContent = String(state.bestScore);

function setModeLabel() {
  if (state.controlMode === "microphone") {
    inputModeValue.textContent = `마이크 · 비상 ${state.emergencyFlapsRemaining}`;
    return;
  }

  if (state.controlMode === "emergency") {
    inputModeValue.textContent = `비상 ${state.emergencyFlapsRemaining}`;
    return;
  }

  inputModeValue.textContent = "모드 선택 대기";
}

function updateMicMeter() {
  const clampedLevel = Math.max(0, Math.min(1, state.microphoneLevel));
  meterFill.style.width = `${Math.round(clampedLevel * 100)}%`;
  meterValue.textContent = `${Math.round(clampedLevel * 100)}%`;
  meterThreshold.style.left = `${Math.round(config.micThreshold * 100)}%`;
}

function resetGame() {
  state.gameStatus = "ready";
  state.score = 0;
  state.spawnTimer = 0;
  state.pipes = [];
  state.lastTime = 0;
  state.lastMicFlapAt = 0;
  state.emergencyFlapsRemaining = config.emergencyFlapsMax;
  state.player.y = canvas.height * 0.42;
  state.player.velocityY = 0;
  state.player.rotation = 0;
  state.player.spinVelocity = 0;
  state.player.wingPhase = 0;
  scoreValue.textContent = "0";
  setModeLabel();
}

function setOverlayMode(mode) {
  if (mode === "select") {
    micModeButton.classList.remove("hidden");
    startButton.classList.add("hidden");
    return;
  }

  micModeButton.classList.add("hidden");
  startButton.classList.remove("hidden");
}

function showOverlay(title, message, mode, notice = "") {
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  overlayNotice.textContent = notice;
  overlayNotice.classList.toggle("hidden", !notice);
  setOverlayMode(mode);
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function showModeSelection(extraMessage = "") {
  const message = extraMessage || "마이크로 시작합니다. 마이크 벽 사이를 지나면 점수가 올라갑니다.";
  state.pendingAction = "mode-select";
  showOverlay("숨 고르기", message, "select", MIC_GUIDE_MESSAGE);
}

function showRestartOverlay() {
  state.pendingAction = "restart";
  showOverlay(
    "호흡 딸림",
    `통과한 붕붕 ${state.score}. 다시 날아오르려면 버튼을 눌러 주세요.`,
    "restart",
    state.controlMode === "microphone"
      ? `마이크 유지, 비상 붕붕 ${config.emergencyFlapsMax}회 충전`
      : `비상 붕붕 ${state.emergencyFlapsRemaining}회`
  );
  startButton.textContent = "한 번 더 붕붕";
}

function startGame() {
  resetGame();
  state.gameStatus = "playing";
  hideOverlay();
}

function gameOver() {
  if (state.gameStatus === "gameover") {
    return;
  }

  state.gameStatus = "gameover";
  state.player.spinVelocity = Math.max(config.gameOverSpinSpeed, Math.abs(state.player.velocityY) * 0.02);

  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    localStorage.setItem(STORAGE_KEY, String(state.bestScore));
    bestScoreValue.textContent = String(state.bestScore);
  }

  showRestartOverlay();
}

function flap() {
  if (state.gameStatus === "idle" || state.gameStatus === "gameover") {
    return;
  }

  if (state.gameStatus !== "playing") {
    return;
  }

  state.player.velocityY = config.flapVelocity;
}

function useEmergencyFlap() {
  if (state.emergencyFlapsRemaining <= 0) {
    return false;
  }

  state.emergencyFlapsRemaining -= 1;
  setModeLabel();
  flap();
  return true;
}

function getDifficultyScore() {
  return Math.max(0, state.score - 5);
}

function getCurrentPipeGap() {
  const tighterGap = config.pipeGap - getDifficultyScore() * config.pipeGapTightenPerPoint;
  return Math.max(config.minPipeGap, tighterGap);
}

function getCurrentPipeSpeed() {
  const speedBonus = Math.min(
    config.maxPipeSpeedBonus,
    getDifficultyScore() * config.pipeSpeedIncreasePerPoint
  );
  return config.pipeSpeed + speedBonus;
}

function getCurrentPipeSpawnInterval() {
  const shorterInterval =
    config.pipeSpawnInterval - getDifficultyScore() * config.pipeSpawnIntervalDecreasePerPoint;
  return Math.max(config.minPipeSpawnInterval, shorterInterval);
}

function spawnPipe() {
  const currentGap = getCurrentPipeGap();
  const minTop = 96;
  const maxTop = canvas.height - currentGap - 140;
  const topHeight = minTop + Math.random() * (maxTop - minTop);

  state.pipes.push({
    x: canvas.width + config.pipeWidth,
    width: config.pipeWidth,
    topHeight,
    bottomY: topHeight + currentGap,
    gap: currentGap,
    scored: false
  });
}

function updatePlayer() {
  state.player.wingPhase +=
    Math.abs(state.player.velocityY) < 1.2 ? config.wingFlapBaseSpeed * 0.9 : config.wingFlapBaseSpeed;

  if (state.player.velocityY < -1.4) {
    state.player.wingPhase += config.wingFlapBoostSpeed;
  }

  if (state.gameStatus === "gameover") {
    state.player.velocityY += config.gravity * 1.18;
    state.player.y += state.player.velocityY;
    state.player.rotation += state.player.spinVelocity;
    state.player.spinVelocity = Math.min(state.player.spinVelocity + 0.004, 0.22);

    const floor = canvas.height - state.player.radius - config.ceilingPadding;
    if (state.player.y >= floor) {
      state.player.y = floor;
      state.player.velocityY = 0;
      state.player.spinVelocity = 0;
      state.player.rotation = Math.min(state.player.rotation, Math.PI * 0.72);
    }
    return;
  }

  state.player.velocityY += config.gravity;
  state.player.y += state.player.velocityY;
  state.player.rotation = Math.max(-0.35, Math.min(0.95, state.player.velocityY * 0.09));

  const ceiling = state.player.radius + config.ceilingPadding;
  const floor = canvas.height - state.player.radius - config.ceilingPadding;

  if (state.player.y <= ceiling) {
    state.player.y = ceiling;
    gameOver();
  }

  if (state.player.y >= floor) {
    state.player.y = floor;
    gameOver();
  }
}

function updatePipes(deltaMs) {
  state.spawnTimer += deltaMs;
  const pipeSpeed = getCurrentPipeSpeed();
  const pipeSpawnInterval = getCurrentPipeSpawnInterval();

  if (state.spawnTimer >= pipeSpawnInterval) {
    spawnPipe();
    state.spawnTimer -= pipeSpawnInterval;
  }

  state.pipes.forEach((pipe) => {
    pipe.x -= pipeSpeed * (deltaMs / 16.6667);

    if (!pipe.scored && pipe.x + pipe.width < state.player.x - state.player.radius * 0.2) {
      pipe.scored = true;
      state.score += 1;
      scoreValue.textContent = String(state.score);
    }
  });

  state.pipes = state.pipes.filter((pipe) => pipe.x + pipe.width > -40);
}

function checkCollisions() {
  const playerLeft = state.player.x - state.player.radius;
  const playerRight = state.player.x + state.player.radius;
  const playerTop = state.player.y - state.player.radius;
  const playerBottom = state.player.y + state.player.radius;

  for (const pipe of state.pipes) {
    const pipeLeft = pipe.x;
    const pipeRight = pipe.x + pipe.width;
    const overlapsX = playerRight > pipeLeft && playerLeft < pipeRight;
    const hitsTop = playerTop < pipe.topHeight;
    const hitsBottom = playerBottom > pipe.bottomY;

    if (overlapsX && (hitsTop || hitsBottom)) {
      gameOver();
      return;
    }
  }
}

function drawCloud(x, y, size) {
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.arc(x + size * 0.8, y + 6, size * 0.85, 0, Math.PI * 2);
  ctx.arc(x - size * 0.9, y + 8, size * 0.75, 0, Math.PI * 2);
  ctx.fill();
}

function drawBackground() {
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, "#bfefff");
  gradient.addColorStop(0.7, "#fff1b6");
  gradient.addColorStop(0.7, "#ebcb71");
  gradient.addColorStop(1, "#d49f49");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.5)";
  drawCloud(70, 100, 34);
  drawCloud(300, 150, 26);
  drawCloud(240, 70, 18);

  ctx.fillStyle = "rgba(255, 198, 51, 0.18)";
  for (let i = -40; i < canvas.width + 80; i += 54) {
    ctx.beginPath();
    ctx.arc(i, canvas.height - 46, 40, Math.PI, Math.PI * 2);
    ctx.fill();
  }
}

function drawRoundRect(x, y, width, height, radius) {
  const safeRadius = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + safeRadius, y);
  ctx.lineTo(x + width - safeRadius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  ctx.lineTo(x + width, y + height - safeRadius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  ctx.lineTo(x + safeRadius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  ctx.lineTo(x, y + safeRadius);
  ctx.quadraticCurveTo(x, y, x + safeRadius, y);
  ctx.closePath();
}

function drawMicPipe(x, y, width, height, upsideDown) {
  ctx.save();

  if (upsideDown) {
    ctx.translate(x + width / 2, height / 2);
    ctx.rotate(Math.PI);
    ctx.translate(-(x + width / 2), -height / 2);
    y = 0;
  }

  const bodyY = upsideDown ? 0 : y;
  const bodyHeight = height;
  const headHeight = Math.max(60, Math.min(88, bodyHeight * 0.26));
  const headWidth = width * 0.82;
  const headX = x + (width - headWidth) / 2;
  const headY = bodyY + bodyHeight - headHeight;
  const handleWidth = width * 0.38;
  const handleX = x + (width - handleWidth) / 2;
  const handleHeight = Math.max(0, bodyHeight - headHeight + 14);
  const handleY = bodyY;
  const neckWidth = width * 0.52;
  const neckX = x + (width - neckWidth) / 2;
  const neckY = headY - 10;
  const neckHeight = 16;

  const shaftGradient = ctx.createLinearGradient(x, 0, x + width, 0);
  shaftGradient.addColorStop(0, "#23262d");
  shaftGradient.addColorStop(0.5, "#565b64");
  shaftGradient.addColorStop(1, "#171a20");
  ctx.fillStyle = shaftGradient;
  drawRoundRect(handleX, handleY, handleWidth, handleHeight, 14);
  ctx.fill();

  ctx.fillStyle = "#2d3138";
  drawRoundRect(neckX, neckY, neckWidth, neckHeight, 8);
  ctx.fill();

  const headGradient = ctx.createLinearGradient(headX, headY, headX, headY + headHeight);
  headGradient.addColorStop(0, "#676c75");
  headGradient.addColorStop(0.45, "#3e434b");
  headGradient.addColorStop(1, "#1f2329");
  ctx.fillStyle = headGradient;
  drawRoundRect(headX, headY, headWidth, headHeight, headWidth * 0.42);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.08)";
  drawRoundRect(headX + 5, headY + 4, headWidth * 0.22, headHeight - 10, headWidth * 0.18);
  ctx.fill();

  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 2.2;
  const lineStartX = headX + headWidth * 0.18;
  const lineEndX = headX + headWidth * 0.82;
  const lineCount = 5;
  const lineSpacing = headHeight / (lineCount + 1);
  for (let i = 1; i <= lineCount; i += 1) {
    const lineY = headY + i * lineSpacing;
    ctx.beginPath();
    ctx.moveTo(lineStartX, lineY);
    ctx.lineTo(lineEndX, lineY);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(handleX + handleWidth * 0.28, handleY + 8);
  ctx.lineTo(handleX + handleWidth * 0.28, handleY + handleHeight - 10);
  ctx.stroke();

  ctx.restore();
}

function drawPipes() {
  state.pipes.forEach((pipe) => {
    drawMicPipe(pipe.x, 0, pipe.width, pipe.topHeight, true);
    drawMicPipe(pipe.x, pipe.bottomY, pipe.width, canvas.height - pipe.bottomY, false);

    if (SHOW_DEBUG_HITBOXES) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 60, 60, 0.9)";
      ctx.lineWidth = 2;
      ctx.strokeRect(pipe.x, 0, pipe.width, pipe.topHeight);
      ctx.strokeRect(pipe.x, pipe.bottomY, pipe.width, canvas.height - pipe.bottomY);
      ctx.restore();
    }
  });
}

function drawFacePlaceholder(centerX, centerY, radius) {
  ctx.fillStyle = "#b4bac4";
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(centerX - radius * 0.28, centerY - radius * 0.16, radius * 0.28, 0, Math.PI * 2);
  ctx.arc(centerX + radius * 0.28, centerY - radius * 0.16, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#2d1d12";
  ctx.beginPath();
  ctx.arc(centerX - radius * 0.28, centerY - radius * 0.16, radius * 0.13, 0, Math.PI * 2);
  ctx.arc(centerX + radius * 0.28, centerY - radius * 0.16, radius * 0.13, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#5b6570";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(centerX, centerY + radius * 0.26, radius * 0.34, 0.1, Math.PI - 0.1);
  ctx.stroke();
}

function drawFaceImageClipped(centerX, centerY, radius) {
  const imageWidth = faceImage.naturalWidth;
  const imageHeight = faceImage.naturalHeight;

  if (!imageWidth || !imageHeight) {
    drawFacePlaceholder(centerX, centerY, radius);
    return;
  }

  const sourceSize = Math.min(imageWidth, imageHeight);
  const sourceX = (imageWidth - sourceSize) / 2;
  const sourceY = (imageHeight - sourceSize) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(
    faceImage,
    sourceX,
    sourceY,
    sourceSize,
    sourceSize,
    centerX - radius,
    centerY - radius,
    radius * 2,
    radius * 2
  );
  ctx.restore();
}

function drawPlayer() {
  const { x, y, radius, rotation, velocityY, wingPhase } = state.player;
  const wingFlap = Math.sin(wingPhase);
  const wingStretch = velocityY < -1 ? 1.22 : 0.96;
  const wingLift = 1 + Math.max(0, wingFlap) * 0.22;
  const faceCenterX = -20;
  const faceRadius = radius * 0.7;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  ctx.fillStyle = `rgba(255,255,255,${0.42 + Math.max(0, wingFlap) * 0.26})`;
  ctx.beginPath();
  ctx.ellipse(2, -19 - wingFlap * 4, 15 * wingStretch, 9 * wingLift, -0.72, 0, Math.PI * 2);
  ctx.ellipse(2, 19 + wingFlap * 4, 15 * wingStretch, 9 * wingLift, 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#221b13";
  ctx.beginPath();
  ctx.ellipse(-3, 0, 26, 21, 0, 0, Math.PI * 2);
  ctx.fill();

  const bodyGradient = ctx.createLinearGradient(-12, -26, 28, 26);
  bodyGradient.addColorStop(0, "#ffe16a");
  bodyGradient.addColorStop(0.55, "#ffc72c");
  bodyGradient.addColorStop(1, "#e6a400");
  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.ellipse(12, 0, 30, 23, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1f1b16";
  [-4, 10, 23].forEach((stripeX, index) => {
    ctx.beginPath();
    ctx.ellipse(stripeX, 0, 4.2 + index * 0.3, 20 - index * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#ffe47d";
  ctx.beginPath();
  ctx.ellipse(18, -4, 9, 7, -0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#222";
  ctx.beginPath();
  ctx.moveTo(42, -4);
  ctx.lineTo(56, 2);
  ctx.lineTo(42, 10);
  ctx.closePath();
  ctx.fill();

  if (faceImageReady && faceImage.naturalWidth > 0) {
    drawFaceImageClipped(faceCenterX, 0, faceRadius);
  } else {
    drawFacePlaceholder(faceCenterX, 0, faceRadius);
  }

  ctx.strokeStyle = "rgba(34, 24, 10, 0.45)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(faceCenterX, 0, faceRadius + 1, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#2f2412";
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(-31, -20);
  ctx.quadraticCurveTo(-39, -28 - wingFlap * 2, -44, -34);
  ctx.moveTo(-23, -18);
  ctx.quadraticCurveTo(-23, -29 - wingFlap * 2, -19, -37);
  ctx.stroke();

  ctx.restore();
}

function drawHudHints() {
  if (state.gameStatus !== "playing") {
    return;
  }

  ctx.fillStyle = "rgba(60, 46, 15, 0.72)";
  ctx.font = "bold 22px Trebuchet MS";
  ctx.fillText(`통과한 붕붕 ${state.score}`, 18, 34);

  ctx.font = "14px Trebuchet MS";

  if (state.controlMode === "microphone") {
    ctx.fillText(`비상 붕붕 ${state.emergencyFlapsRemaining}회`, 18, 56);
    ctx.fillText("호흡이 문턱을 넘으면 상승", 18, 76);
    return;
  }

  ctx.fillText(`비상 붕붕 ${state.emergencyFlapsRemaining}회`, 18, 56);
  ctx.fillText("비상 붕붕으로 버티는 중", 18, 76);

  const gapText = `틈 ${Math.round(getCurrentPipeGap())}`;
  const speedText = `속도 ${getCurrentPipeSpeed().toFixed(1)}`;
  const spacingText = `간격 ${Math.round(getCurrentPipeSpawnInterval())}ms`;
  ctx.fillText(`${gapText}  ${speedText}  ${spacingText}`, 18, 96);
}

function render() {
  drawBackground();
  drawPipes();
  drawPlayer();
  drawHudHints();
}

function sampleMicrophoneLevel() {
  if (!analyserNode || !microphoneData) {
    state.microphoneLevel *= 0.88;
    updateMicMeter();
    return 0;
  }

  analyserNode.getByteTimeDomainData(microphoneData);

  let sumSquares = 0;
  for (let index = 0; index < microphoneData.length; index += 1) {
    const normalized = (microphoneData[index] - 128) / 128;
    sumSquares += normalized * normalized;
  }

  const rms = Math.sqrt(sumSquares / microphoneData.length);

  if (state.microphoneNoiseFloor === 0) {
    state.microphoneNoiseFloor = rms;
  } else {
    const shouldTreatAsBackground =
      rms < state.microphoneNoiseFloor + config.micNoiseFloorLockMargin ||
      state.gameStatus !== "playing";

    if (shouldTreatAsBackground) {
      const followSpeed =
        rms < state.microphoneNoiseFloor
          ? config.micNoiseFloorFollowDown
          : config.micNoiseFloorFollowUp;
      state.microphoneNoiseFloor += (rms - state.microphoneNoiseFloor) * followSpeed;
    }
  }

  const adjustedLevel = Math.max(
    0,
    (rms - state.microphoneNoiseFloor - config.micNoisePadding) * config.micInputGain
  );
  const smoothing =
    adjustedLevel > state.microphoneLevel ? config.micSmoothingRise : config.micSmoothingFall;
  state.microphoneLevel += (adjustedLevel - state.microphoneLevel) * smoothing;
  updateMicMeter();
  return state.microphoneLevel;
}

function updateMicrophoneFlight(timestamp) {
  if (state.controlMode !== "microphone") {
    if (state.microphoneLevel > 0.001) {
      state.microphoneLevel *= 0.88;
      updateMicMeter();
    }
    return;
  }

  const level = sampleMicrophoneLevel();
  if (
    state.gameStatus === "playing" &&
    level >= config.micThreshold &&
    timestamp - state.lastMicFlapAt >= config.micBoostCooldown
  ) {
    state.lastMicFlapAt = timestamp;
    flap();
  }
}

function update(timestamp) {
  if (!state.lastTime) {
    state.lastTime = timestamp;
  }

  const deltaMs = Math.min(32, timestamp - state.lastTime);
  state.lastTime = timestamp;

  updateMicrophoneFlight(timestamp);

  if (state.gameStatus === "playing" || state.gameStatus === "gameover") {
    updatePlayer();
  }

  if (state.gameStatus === "playing") {
    updatePipes(deltaMs);
    checkCollisions();
  }

  render();
  animationFrameId = window.requestAnimationFrame(update);
}

function stopMicrophone() {
  if (microphoneSource) {
    microphoneSource.disconnect();
    microphoneSource = null;
  }

  if (microphoneStream) {
    microphoneStream.getTracks().forEach((track) => track.stop());
    microphoneStream = null;
  }

  analyserNode = null;
  microphoneData = null;
  state.microphoneLevel = 0;
  state.microphoneNoiseFloor = 0;
  updateMicMeter();
}

async function ensureAudioContext() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("AudioContext unsupported");
    }
    audioContext = new AudioContextClass();
  }

  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }
}

async function enableMicrophoneMode() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("getUserMedia unsupported");
  }

  await ensureAudioContext();

  if (!microphoneStream) {
    microphoneStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
  }

  if (!analyserNode) {
    analyserNode = audioContext.createAnalyser();
    analyserNode.fftSize = 1024;
    analyserNode.smoothingTimeConstant = 0.82;
    microphoneData = new Uint8Array(analyserNode.fftSize);
  }

  if (!microphoneSource) {
    microphoneSource = audioContext.createMediaStreamSource(microphoneStream);
    microphoneSource.connect(analyserNode);
  }

  state.controlMode = "microphone";
  state.micPermissionDenied = false;
  setModeLabel();
  startGame();
}

function fallbackToEmergencyMode(reasonMessage) {
  stopMicrophone();
  state.controlMode = "emergency";
  setModeLabel();
  state.micPermissionDenied = true;
  state.pendingAction = "restart";
  showOverlay("숨 고르기", reasonMessage, "restart", MIC_FAIL_MESSAGE);
  startButton.textContent = "비상 붕붕 시작";
}

async function chooseMicrophoneMode() {
  try {
    await enableMicrophoneMode();
  } catch (error) {
    console.error("Microphone mode failed:", error);
    fallbackToEmergencyMode("마이크 없이 시작합니다. 비상 붕붕은 3회만 사용할 수 있습니다.");
  }
}

function handlePrimaryInput(event) {
  if (event) {
    event.preventDefault();
  }

  if (!state.controlMode) {
    return;
  }

  if (state.gameStatus === "ready") {
    startGame();
    return;
  }

  useEmergencyFlap();
}

canvas.addEventListener("pointerdown", handlePrimaryInput);

micModeButton.addEventListener("click", async () => {
  await chooseMicrophoneMode();
});

startButton.addEventListener("click", async () => {
  if (state.pendingAction === "mode-select") {
    await chooseMicrophoneMode();
    return;
  }

  if (state.controlMode === "microphone" && !state.micPermissionDenied) {
    try {
      await ensureAudioContext();
    } catch (error) {
      console.error("Audio resume failed:", error);
    }
  }

  startGame();
});

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" && event.code !== "ArrowUp") {
    return;
  }

  event.preventDefault();

  if (!state.controlMode) {
    return;
  }

  if (state.gameStatus === "ready") {
    startGame();
    return;
  }

  useEmergencyFlap();
});

setModeLabel();
updateMicMeter();
resetGame();
showModeSelection();
render();
animationFrameId = window.requestAnimationFrame(update);

window.addEventListener("beforeunload", () => {
  window.cancelAnimationFrame(animationFrameId);
  stopMicrophone();
  if (audioContext) {
    audioContext.close().catch(() => {});
  }
});
