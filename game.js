'use strict';

/* ============================================================
   Neon Breakout — game logic & canvas rendering
   ============================================================ */

// ---------- DOM references ----------
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
const TAU = Math.PI * 2;

// Render the canvas backing store at device resolution (capped at 2x) so
// bricks, the ball and effects stay sharp on high-DPI displays.
const PIXEL_RATIO = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
if (PIXEL_RATIO !== 1) {
    canvas.width = Math.round(W * PIXEL_RATIO);
    canvas.height = Math.round(H * PIXEL_RATIO);
}

const scoreEl = document.getElementById('score');
const livesEl = document.getElementById('lives');
const levelEl = document.getElementById('level');
const restartBtn = document.getElementById('restartBtn');

const overlay = document.getElementById('overlay');
const overlayKicker = document.getElementById('overlayKicker');
const overlayTitle = document.getElementById('overlayTitle');
const overlayMessage = document.getElementById('overlayMessage');
const playAgainBtn = document.getElementById('playAgainBtn');

const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

// ---------- Tuning ----------
const PADDLE_WIDTH = 112;
const PADDLE_HEIGHT = 16;
const PADDLE_Y = H - 38;
const BALL_RADIUS = 8;
const BASE_SPEED = 5.3;
const MAX_SPEED = 10.6;
const LIFE_HEART = '❤️';

const BRICK_COLS = 8;
const BRICK_MARGIN_X = 40;
const BRICK_GAP_X = 10;
const BRICK_GAP_Y = 10;
const BRICK_TOP = 56;
const BRICK_HEIGHT = 26;
const BRICK_WIDTH = (W - BRICK_MARGIN_X * 2 - BRICK_GAP_X * (BRICK_COLS - 1)) / BRICK_COLS;
const MAX_BRICK_ROWS = 8;

const MAX_PARTICLES = 520;
const TRANSITION_SECONDS = 1.65;

const PALETTE = [
    { top: '#ff9cc4', base: '#ff4d8d', bottom: '#c9186b', glow: '#ff4d8d' },
    { top: '#ffd28f', base: '#ff9f43', bottom: '#d95b0c', glow: '#ff9f43' },
    { top: '#fff3a6', base: '#ffd43b', bottom: '#d29a00', glow: '#ffd43b' },
    { top: '#93f2d4', base: '#2ed3a3', bottom: '#0b8f74', glow: '#2ed3a3' },
    { top: '#93e8ff', base: '#2bb8ff', bottom: '#0b6fc2', glow: '#38bdf8' },
    { top: '#aeb8ff', base: '#6c7bff', bottom: '#3b45c9', glow: '#6c7bff' },
    { top: '#e4adff', base: '#b967ff', bottom: '#7a2bd1', glow: '#c084fc' },
    { top: '#ffb0aa', base: '#ff6b6b', bottom: '#c92a3e', glow: '#ff6b6b' }
];

// ---------- State ----------
let paddle = null;
let ball = null;
let bricks = [];
let bricksRemaining = 0;
let score = 0;
let lives = 3;
let level = 1;

// 'playing' | 'transition' | 'gameover'
let state = 'playing';
let transitionStartedAt = 0;

let particles = [];
let rings = [];
let popups = [];
let trail = [];
let stars = [];

let shake = 0;
let lossFlash = 0;

let lastTime = performance.now();

// ---------- Small helpers ----------
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const rand = (min, max) => min + Math.random() * (max - min);
const rgb = (r, g, b, a) => `rgba(${r}, ${g}, ${b}, ${a})`;

function roundRectPath(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
}

function bump(el, scale) {
    if (reduceMotion || !el || typeof el.animate !== 'function') return;
    el.animate(
        [
            { transform: 'scale(1)' },
            { transform: `scale(${scale})`, offset: 0.35 },
            { transform: 'scale(1)' }
        ],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
    );
}

// ---------- Animated canvas backdrop ----------
function createStars() {
    const colors = ['190, 215, 255', '125, 211, 252', '221, 214, 254', '251, 207, 232'];
    stars = [];
    for (let i = 0; i < 88; i++) {
        stars.push({
            x: Math.random() * W,
            y: Math.random() * H,
            r: rand(0.5, 1.65),
            alpha: rand(0.2, 0.62),
            phase: Math.random() * TAU,
            twinkle: rand(0.0006, 0.0022),
            drift: rand(0.002, 0.008),
            color: colors[i % colors.length]
        });
    }
}

function drawGlowBlob(cx, cy, radius, color, alpha) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    g.addColorStop(0, `rgba(${color}, ${alpha})`);
    g.addColorStop(0.45, `rgba(${color}, ${alpha * 0.35})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fill();
}

function drawBackground(t) {
    // Deep space base
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070a1f');
    bg.addColorStop(0.52, '#0b0d2a');
    bg.addColorStop(1, '#050614');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Slow-drifting nebula colour washes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawGlowBlob(
        W * 0.2 + Math.sin(t * 0.00012) * 70,
        H * 0.26 + Math.cos(t * 0.00016) * 42,
        320, '99, 102, 241', 0.18 + Math.sin(t * 0.0004) * 0.025
    );
    drawGlowBlob(
        W * 0.84 + Math.cos(t * 0.0001) * 58,
        H * 0.36 + Math.sin(t * 0.00014) * 48,
        300, '236, 72, 153', 0.1
    );
    drawGlowBlob(
        W * 0.5 + Math.sin(t * 0.00008 + 1.6) * 95,
        H * 0.92 + Math.cos(t * 0.00011) * 26,
        350, '34, 211, 238', 0.08
    );
    ctx.restore();

    // Slow scrolling grid
    const spacing = 50;
    const offset = (t * 0.006) % spacing;
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += spacing) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, H);
    }
    for (let y = -spacing + offset; y <= H + spacing; y += spacing) {
        const yy = Math.round(y) + 0.5;
        ctx.moveTo(0, yy);
        ctx.lineTo(W, yy);
    }
    ctx.stroke();
    ctx.restore();

    // Twinkling, slowly falling stars
    for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const y = ((s.y + t * s.drift) % (H + 24)) - 12;
        const twinkle = 0.5 + 0.5 * Math.sin(t * s.twinkle + s.phase);
        const alpha = s.alpha * (0.35 + 0.65 * twinkle);
        if (alpha <= 0.01) continue;

        ctx.fillStyle = `rgba(${s.color}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, y, s.r, 0, TAU);
        ctx.fill();

        if (s.r > 1.3) {
            ctx.strokeStyle = `rgba(${s.color}, ${(alpha * 0.32).toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(s.x - s.r * 2.6, y);
            ctx.lineTo(s.x + s.r * 2.6, y);
            ctx.moveTo(s.x, y - s.r * 2.6);
            ctx.lineTo(s.x, y + s.r * 2.6);
            ctx.stroke();
        }
    }
}

// ---------- HUD + overlay ----------
// Keeps large numbers inside their cards on narrow screens by shrinking the font
// only when the value would otherwise overflow.
function fitStatValue(el) {
    if (!el) return;
    const card = el.closest('.stat-card');
    if (!card) return;

    el.style.fontSize = '';
    const styles = getComputedStyle(card);
    const available = card.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    const needed = el.scrollWidth;

    if (available > 0 && needed > available) {
        const baseSize = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = `${Math.max(9, baseSize * (available / needed) * 0.96)}px`;
    }
}

function updateScoreBoard() {
    scoreEl.textContent = String(score);
    livesEl.textContent = LIFE_HEART.repeat(Math.max(0, lives));
    levelEl.textContent = String(level);
    fitStatValue(scoreEl);
    fitStatValue(levelEl);
}

window.addEventListener('resize', () => {
    fitStatValue(scoreEl);
    fitStatValue(levelEl);
});

function hideOverlay() {
    const focusWasInside = overlay.contains(document.activeElement);
    overlay.classList.remove('is-visible');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.inert = true;
    // Keep keyboard users anchored to a real control after the dialog closes
    if (focusWasInside && typeof restartBtn.focus === 'function') {
        restartBtn.focus({ preventScroll: true });
    }
}

function showBanner(clearedLevel) {
    overlay.dataset.mode = 'banner';
    overlayKicker.textContent = `Level ${clearedLevel} cleared`;
    overlayTitle.textContent = `Level ${level}`;
    overlayMessage.textContent = `${bricks.length} fresh bricks • Get ready!`;
    playAgainBtn.hidden = true;
    overlay.setAttribute('role', 'status');
    overlay.removeAttribute('aria-modal');
    overlay.setAttribute('aria-label', `Level ${clearedLevel} cleared. Level ${level} starting.`);
    overlay.classList.add('is-visible');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.inert = false;
}

function showGameOver() {
    overlay.dataset.mode = 'gameover';
    overlayKicker.textContent = 'Final score';
    overlayTitle.textContent = 'Game Over';
    overlayMessage.textContent = `${score} points — you reached level ${level}.`;
    playAgainBtn.hidden = false;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Game over');
    overlay.classList.add('is-visible');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.inert = false;

    const focusPlayAgain = () => {
        if (state === 'gameover') playAgainBtn.focus({ preventScroll: true });
    };
    focusPlayAgain();
    requestAnimationFrame(focusPlayAgain);
}

// ---------- Setup ----------
function getServeSpeed() {
    return BASE_SPEED + Math.min(level - 1, 8) * 0.16;
}

function createBricks() {
    const rows = Math.min(MAX_BRICK_ROWS, 3 + level); // level 1 = 4 rows, grows to 8
    bricks = [];
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < BRICK_COLS; col++) {
            bricks.push({
                x: BRICK_MARGIN_X + col * (BRICK_WIDTH + BRICK_GAP_X),
                y: BRICK_TOP + row * (BRICK_HEIGHT + BRICK_GAP_Y),
                width: BRICK_WIDTH,
                height: BRICK_HEIGHT,
                alive: true,
                row,
                col,
                colorIndex: (row + level - 1) % PALETTE.length
            });
        }
    }
    bricksRemaining = bricks.length;
}

function resetBall() {
    ball = {
        x: paddle.x + paddle.width / 2,
        y: paddle.y - BALL_RADIUS - 9,
        radius: BALL_RADIUS,
        dx: 0,
        dy: 0
    };
    trail = [];
}

function launchBall() {
    const speed = getServeSpeed();
    const dx = (Math.random() < 0.5 ? -1 : 1) * speed * rand(0.14, 0.3);
    ball.x = paddle.x + paddle.width / 2;
    ball.y = paddle.y - BALL_RADIUS - 9;
    ball.dx = dx;
    ball.dy = -Math.sqrt(Math.max(1, speed * speed - dx * dx));
}

function initGame() {
    score = 0;
    lives = 3;
    level = 1;
    particles = [];
    rings = [];
    popups = [];
    trail = [];
    shake = 0;
    lossFlash = 0;
    transitionStartedAt = 0;
    state = 'playing';

    paddle = {
        x: W / 2 - PADDLE_WIDTH / 2,
        targetX: W / 2 - PADDLE_WIDTH / 2,
        y: PADDLE_Y,
        width: PADDLE_WIDTH,
        height: PADDLE_HEIGHT,
        flash: 0
    };

    createBricks();
    resetBall();
    launchBall();
    updateScoreBoard();
    hideOverlay();
    lastTime = performance.now();
}

// ---------- Frame update ----------
function update(dt) {
    // Smooth, time-based paddle follow
    if (paddle) {
        const follow = 1 - Math.pow(0.5, dt);
        paddle.x += (paddle.targetX - paddle.x) * follow;
        if (Math.abs(paddle.targetX - paddle.x) < 0.02) paddle.x = paddle.targetX;
    }

    if (state === 'gameover') {
        updateEffects(dt);
        return;
    }

    if (state === 'transition') {
        if (ball) {
            // Ball sits on the paddle while the next level banner is up
            ball.x = paddle.x + paddle.width / 2;
            ball.y = paddle.y - BALL_RADIUS - 9;
        }
        updateEffects(dt);
        if (performance.now() - transitionStartedAt >= TRANSITION_SECONDS * 1000) {
            hideOverlay();
            state = 'playing';
            launchBall();
        }
        return;
    }

    updateEffects(dt);

    // Sub-step physics so fast balls can never tunnel through bricks or the paddle
    let remaining = dt;
    while (remaining > 0.0001 && state === 'playing') {
        const step = Math.min(remaining, 0.5);
        stepPhysics(step);
        remaining -= step;
    }
}

function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
            particles.splice(i, 1);
            continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.gravity * dt;
        const drag = Math.pow(p.drag, dt);
        p.vx *= drag;
        p.vy *= drag;
        p.rotation += p.spin * dt;
    }

    for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.life -= dt;
        if (ring.life <= 0) {
            rings.splice(i, 1);
            continue;
        }
        ring.radius += (ring.maxRadius - ring.radius) * Math.min(1, 0.2 * dt);
    }

    for (let i = popups.length - 1; i >= 0; i--) {
        const popup = popups[i];
        popup.life -= dt;
        if (popup.life <= 0) {
            popups.splice(i, 1);
            continue;
        }
        popup.y -= 0.55 * dt;
    }

    if (paddle) paddle.flash *= Math.pow(0.88, dt);
    shake *= Math.pow(0.86, dt);
    if (shake < 0.04) shake = 0;
    lossFlash *= Math.pow(0.9, dt);
    if (lossFlash < 0.01) lossFlash = 0;
}

// ---------- Physics ----------
function stepPhysics(step) {
    ball.x += ball.dx * step;
    ball.y += ball.dy * step;

    // Side walls (reflect without letting the ball leave the playfield)
    if (ball.x - BALL_RADIUS < 0) {
        ball.x = BALL_RADIUS;
        ball.dx = Math.abs(ball.dx);
    } else if (ball.x + BALL_RADIUS > W) {
        ball.x = W - BALL_RADIUS;
        ball.dx = -Math.abs(ball.dx);
    }

    // Ceiling
    if (ball.y - BALL_RADIUS < 0) {
        ball.y = BALL_RADIUS;
        ball.dy = Math.abs(ball.dy);
    }

    // Paddle
    if (
        ball.dy > 0 &&
        ball.x + BALL_RADIUS >= paddle.x &&
        ball.x - BALL_RADIUS <= paddle.x + paddle.width &&
        ball.y + BALL_RADIUS >= paddle.y &&
        ball.y - BALL_RADIUS <= paddle.y + paddle.height
    ) {
        bounceOffPaddle();
    }

    // Bricks (breaking the final brick switches state to 'transition')
    checkBrickCollisions();
    if (state !== 'playing') return;

    // Fell past the paddle and out of the arena
    if (ball.y - BALL_RADIUS > H) {
        loseLife();
        return;
    }

    recordTrail();
}

function recordTrail() {
    const last = trail[trail.length - 1];
    if (last) {
        const dx = ball.x - last.x;
        const dy = ball.y - last.y;
        if (dx * dx + dy * dy < 16) return;
    }
    trail.push({ x: ball.x, y: ball.y });
    if (trail.length > 16) trail.shift();
}

function bounceOffPaddle() {
    const half = paddle.width / 2;
    const normalized = clamp((ball.x - (paddle.x + half)) / half, -1, 1);
    const currentSpeed = Math.hypot(ball.dx, ball.dy) || getServeSpeed();
    const speed = Math.min(MAX_SPEED, Math.max(getServeSpeed(), currentSpeed * 1.028 + 0.04));
    const angle = normalized * (Math.PI / 3); // up to 60° away from straight up

    ball.y = paddle.y - BALL_RADIUS - 0.2;
    ball.dx = Math.sin(angle) * speed;
    ball.dy = -Math.cos(angle) * speed;

    paddle.flash = 1;
    shake = Math.min(4.2, shake + 1.3);
    rings.push({
        x: ball.x, y: paddle.y, radius: 6, maxRadius: 34,
        life: 13, maxLife: 13, lineWidth: 2, color: '#67e8f9'
    });
    spawnPaddleSparks(ball.x, paddle.y);
}

function checkBrickCollisions() {
    const r = BALL_RADIUS;

    for (let i = 0; i < bricks.length; i++) {
        const b = bricks[i];
        if (!b.alive) continue;

        // Closest point on the brick to the ball's centre
        const nearestX = clamp(ball.x, b.x, b.x + b.width);
        const nearestY = clamp(ball.y, b.y, b.y + b.height);
        const dx = ball.x - nearestX;
        const dy = ball.y - nearestY;
        const distSq = dx * dx + dy * dy;
        if (distSq > r * r) continue;

        if (distSq > 0.0001) {
            // Circle-vs-corner/edge collision: reflect across the contact normal
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const vn = ball.dx * nx + ball.dy * ny;
            if (vn < 0) {
                ball.dx -= 2 * vn * nx;
                ball.dy -= 2 * vn * ny;
            }
            const push = r - dist + 0.05;
            ball.x += nx * push;
            ball.y += ny * push;
        } else {
            // Centre ended up inside the brick: resolve along the shallowest axis
            const overlapLeft = ball.x + r - b.x;
            const overlapRight = b.x + b.width - (ball.x - r);
            const overlapTop = ball.y + r - b.y;
            const overlapBottom = b.y + b.height - (ball.y - r);
            const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

            if (minOverlap === overlapTop) {
                ball.y = b.y - r - 0.1;
                ball.dy = -Math.abs(ball.dy);
            } else if (minOverlap === overlapBottom) {
                ball.y = b.y + b.height + r + 0.1;
                ball.dy = Math.abs(ball.dy);
            } else if (minOverlap === overlapLeft) {
                ball.x = b.x - r - 0.1;
                ball.dx = -Math.abs(ball.dx);
            } else {
                ball.x = b.x + b.width + r + 0.1;
                ball.dx = Math.abs(ball.dx);
            }
        }

        // Corner hits can (rarely) flatten the bounce into a pure horizontal orbit;
        // keep a healthy vertical component so the ball always returns to the paddle.
        ensurePlayableAngle();

        breakBrick(b);
        return true;
    }

    return false;
}

function ensurePlayableAngle() {
    const speed = Math.hypot(ball.dx, ball.dy);
    if (speed === 0) return;

    const minVertical = speed * 0.22;
    if (Math.abs(ball.dy) < minVertical) {
        const direction = ball.dy > 0 ? 1 : (ball.dy < 0 ? -1 : (ball.y < H / 2 ? 1 : -1));
        ball.dy = direction * minVertical;
        ball.dx = Math.sign(ball.dx || 1) * Math.sqrt(Math.max(0, speed * speed - ball.dy * ball.dy));
    }
}

function breakBrick(b) {
    b.alive = false;
    bricksRemaining -= 1;

    const points = 10 * level;
    score += points;
    scoreEl.textContent = String(score);
    fitStatValue(scoreEl);
    bump(scoreEl, 1.16);

    const color = PALETTE[b.colorIndex];
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const impactX = clamp(ball.x, b.x + 6, b.x + b.width - 6);
    const impactY = clamp(ball.y, b.y + 4, b.y + b.height - 4);

    spawnBrickBurst(b, color, impactX, impactY);
    rings.push({
        x: cx, y: cy, radius: 10, maxRadius: 48,
        life: 16, maxLife: 16, lineWidth: 2.6, color: color.glow
    });
    popups.push({
        x: cx, y: b.y + 2, text: `+${points}`,
        color: color.top, life: 46, maxLife: 46
    });

    shake = Math.min(4.2, shake + 1.6);
    if (paddle) paddle.flash = Math.max(paddle.flash, 0.25);

    if (bricksRemaining <= 0) checkWin();
}

function checkWin() {
    if (bricksRemaining > 0) return false;

    const clearedLevel = level;
    level += 1;
    createBricks();
    resetBall();
    updateScoreBoard();
    bump(levelEl, 1.2);

    state = 'transition';
    transitionStartedAt = performance.now();

    spawnCelebration();
    showBanner(clearedLevel);
    return true;
}

function loseLife() {
    if (state !== 'playing') return;

    lives -= 1;
    updateScoreBoard();
    bump(livesEl, 1.2);

    // Little pink burst where the ball slipped away
    spawnLossBurst(clamp(ball.x, 16, W - 16), H - 8);
    rings.push({
        x: clamp(ball.x, 24, W - 24), y: H - 4, radius: 8, maxRadius: 58,
        life: 17, maxLife: 17, lineWidth: 2.4, color: '#fb7185'
    });
    lossFlash = 1;
    shake = Math.min(6.5, shake + 4);
    trail = [];

    if (lives <= 0) {
        state = 'gameover';
        ball.dx = 0;
        ball.dy = 0;
        ball.y = H + 60; // keep it out of sight behind the overlay
        showGameOver();
    } else {
        resetBall();
        launchBall();
    }
}

// ---------- Particle + ring spawners ----------
function addParticle(particle) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(particle);
}

function spawnBrickBurst(brick, color, impactX, impactY) {
    // Bright additive sparks
    const sparkCount = reduceMotion ? 8 : 16;
    for (let i = 0; i < sparkCount; i++) {
        const angle = Math.random() * TAU;
        const speed = rand(1.2, 5.4);
        const maxLife = rand(22, 46);
        addParticle({
            type: 'spark',
            x: impactX + rand(-brick.width * 0.22, brick.width * 0.22),
            y: impactY + rand(-brick.height * 0.22, brick.height * 0.22),
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 1.1,
            gravity: 0.08,
            drag: 0.965,
            size: rand(1.1, 2.4),
            color: i % 4 === 0 ? '#ffffff' : (i % 2 === 0 ? color.glow : color.top),
            life: maxLife,
            maxLife,
            fade: 1,
            rotation: 0,
            spin: 0
        });
    }

    // Chunky candy-glass shards
    const shardCount = reduceMotion ? 3 : 6;
    for (let i = 0; i < shardCount; i++) {
        const maxLife = rand(28, 46);
        addParticle({
            type: 'shard',
            x: rand(brick.x + 6, brick.x + brick.width - 6),
            y: rand(brick.y + 5, brick.y + brick.height - 5),
            vx: rand(-3.8, 3.8),
            vy: rand(-4.2, -0.8),
            gravity: 0.2,
            drag: 0.985,
            size: rand(4, 8.5),
            color: i % 2 === 0 ? color.base : color.bottom,
            life: maxLife,
            maxLife,
            fade: 0.35,
            rotation: Math.random() * TAU,
            spin: rand(-0.28, 0.28)
        });
    }
}

function spawnPaddleSparks(x, y) {
    const count = reduceMotion ? 3 : 7;
    for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + rand(-1.15, 1.15);
        const speed = rand(0.8, 2.8);
        const maxLife = rand(14, 24);
        addParticle({
            type: 'spark',
            x: x + rand(-16, 16),
            y: y - 1,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            gravity: 0.07,
            drag: 0.94,
            size: rand(0.9, 1.8),
            color: i % 2 === 0 ? '#a5f3fc' : '#c4b5fd',
            life: maxLife,
            maxLife,
            fade: 1,
            rotation: 0,
            spin: 0
        });
    }
}

function spawnLossBurst(x, y) {
    const colors = ['#fb7185', '#f472b6', '#fda4af', '#ffffff', '#f43f5e'];
    const count = reduceMotion ? 10 : 24;
    for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + rand(-1.25, 1.25);
        const speed = rand(1.2, 6);
        const maxLife = rand(24, 46);
        addParticle({
            type: 'spark',
            x: x + rand(-18, 18),
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            gravity: 0.1,
            drag: 0.965,
            size: rand(1.1, 2.6),
            color: colors[i % colors.length],
            life: maxLife,
            maxLife,
            fade: 1,
            rotation: 0,
            spin: 0
        });
    }
}

function spawnCelebration() {
    const count = reduceMotion ? 28 : 84;
    for (let i = 0; i < count; i++) {
        const pal = PALETTE[i % PALETTE.length];
        const maxLife = rand(72, 124);
        addParticle({
            type: 'confetti',
            x: rand(18, W - 18),
            y: rand(-70, 16),
            vx: rand(-1.7, 1.7),
            vy: rand(1.2, 4.2),
            gravity: 0.075,
            drag: 0.992,
            size: rand(4.5, 9),
            color: i % 3 === 0 ? pal.top : (i % 3 === 1 ? pal.base : '#ffffff'),
            life: maxLife,
            maxLife,
            fade: 0.3,
            rotation: Math.random() * TAU,
            spin: rand(-0.3, 0.3)
        });
    }
}

// ---------- Canvas renderers ----------
function drawBricks(t) {
    for (let i = 0; i < bricks.length; i++) {
        const b = bricks[i];
        if (!b.alive) continue;

        const c = PALETTE[b.colorIndex];
        const x = b.x;
        const y = b.y;
        const w = b.width;
        const h = b.height;
        const r = 7;
        const breathe = reduceMotion ? 0 : 0.5 + 0.5 * Math.sin(t * 0.002 + b.col * 0.55 + b.row * 0.8);

        // Neon halo + gradient body
        ctx.save();
        ctx.shadowColor = c.glow;
        ctx.shadowBlur = 10 + breathe * 5;
        ctx.shadowOffsetY = 2;
        roundRectPath(ctx, x, y, w, h, r);
        const body = ctx.createLinearGradient(0, y, 0, y + h);
        body.addColorStop(0, c.top);
        body.addColorStop(0.5, c.base);
        body.addColorStop(1, c.bottom);
        ctx.fillStyle = body;
        ctx.fill();
        ctx.restore();

        // Glassy overlay: top gloss, diagonal sheen, bottom shade
        ctx.save();
        roundRectPath(ctx, x, y, w, h, r);
        ctx.clip();

        const gloss = ctx.createLinearGradient(0, y, 0, y + h * 0.62);
        gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
        gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = gloss;
        ctx.fillRect(x, y, w, h * 0.62);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.62, y - 1);
        ctx.lineTo(x + w * 0.76, y - 1);
        ctx.lineTo(x + w * 0.58, y + h + 1);
        ctx.lineTo(x + w * 0.44, y + h + 1);
        ctx.closePath();
        ctx.fill();

        const shade = ctx.createLinearGradient(0, y + h * 0.55, 0, y + h);
        shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
        shade.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
        ctx.fillStyle = shade;
        ctx.fillRect(x, y, w, h);
        ctx.restore();

        // Crisp rim light
        ctx.save();
        roundRectPath(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r - 0.75);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    }
}

function drawPaddle(t) {
    const x = paddle.x;
    const y = paddle.y;
    const w = paddle.width;
    const h = paddle.height;
    const flash = clamp(paddle.flash, 0, 1);
    const breathe = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 0.004);

    // Soft under-glow
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 4, x + w / 2, y + h / 2, w * 0.82);
    glow.addColorStop(0, `rgba(99, 102, 241, ${0.26 + flash * 0.25})`);
    glow.addColorStop(0.55, `rgba(34, 211, 238, ${0.08 + flash * 0.08})`);
    glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2 + 3, w * 0.82, 36, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Gradient body with a neon halo
    ctx.save();
    ctx.shadowColor = flash > 0.35 ? '#a5f3fc' : '#7c6cff';
    ctx.shadowBlur = 16 + breathe * 5 + flash * 20;
    ctx.shadowOffsetY = 3;
    roundRectPath(ctx, x, y, w, h, h / 2);
    const body = ctx.createLinearGradient(x, 0, x + w, 0);
    body.addColorStop(0, '#22d3ee');
    body.addColorStop(0.34, '#6366f1');
    body.addColorStop(0.7, '#a855f7');
    body.addColorStop(1, '#f472b6');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.restore();

    // Glassy sheen and details
    ctx.save();
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.clip();

    const sheen = ctx.createLinearGradient(0, y, 0, y + h);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);

    // Centre light bar grows brighter on impact
    ctx.fillStyle = `rgba(255, 255, 255, ${0.72 + flash * 0.22})`;
    roundRectPath(ctx, x + w / 2 - 18, y + 3.4, 36, 2.4, 1.2);
    ctx.fill();

    // End-cap glints
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(x + 12, y + h / 2, 2.1, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + w - 12, y + h / 2, 2.1, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Rim light
    ctx.save();
    roundRectPath(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, h / 2 - 0.75);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
}

function drawTrail() {
    if (!trail.length) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        const k = (i + 1) / trail.length; // oldest → newest
        const radius = BALL_RADIUS * (0.3 + k * 0.75);

        ctx.globalAlpha = k * k * 0.3;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 1.9, 0, TAU);
        ctx.fill();

        ctx.globalAlpha = k * k * 0.36;
        ctx.fillStyle = '#e0f7ff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 0.55, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

function drawBall(t) {
    if (!ball || ball.y > H + BALL_RADIUS + 8) return;

    const r = BALL_RADIUS;
    const x = ball.x;
    const y = ball.y;
    const wave = reduceMotion ? 0 : Math.sin(t * 0.006);
    const pulse = 1 + wave * 0.07;

    // Pulsing cyan halo
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloRadius = 38 * pulse;
    const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, haloRadius);
    halo.addColorStop(0, 'rgba(186, 246, 255, 0.62)');
    halo.addColorStop(0.24, 'rgba(56, 189, 248, 0.32)');
    halo.addColorStop(0.58, 'rgba(99, 102, 241, 0.12)');
    halo.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, haloRadius, 0, TAU);
    ctx.fill();

    // Thin energy ring breathing around the ball
    ctx.strokeStyle = `rgba(165, 243, 252, ${0.28 + wave * 0.1})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 16 + wave * 2.6, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // Glowing core
    ctx.save();
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 24;
    const core = ctx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.08, x, y, r * 1.05);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.36, '#e0fbff');
    core.addColorStop(0.72, '#67e8f9');
    core.addColorStop(1, '#0891b2');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Specular highlight + rim
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(x - r * 0.34, y - r * 0.38, r * 0.27, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r - 0.5, 0, TAU);
    ctx.stroke();
}

function drawRings() {
    if (!rings.length) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rings.length; i++) {
        const ring = rings[i];
        const k = Math.max(0, ring.life / ring.maxLife);
        ctx.globalAlpha = k * k * 0.85;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(0.4, ring.lineWidth * k);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.radius, 0, TAU);
        ctx.stroke();
    }
    ctx.restore();
}

function drawParticles() {
    if (!particles.length) return;

    // Candy shards and confetti (normal blending)
    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.type === 'spark') continue;

        const alpha = Math.max(0, Math.min(1, (p.life / p.maxLife) / p.fade));
        const h = p.size * 0.66;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.type === 'confetti') {
            roundRectPath(ctx, -p.size / 2, -h / 2, p.size, h, 1.4);
            ctx.fill();
        } else {
            ctx.fillRect(-p.size / 2, -h / 2, p.size, h);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
            ctx.fillRect(-p.size / 2, -h / 2, p.size, 1.2);
        }
        ctx.restore();
    }

    // Glowing sparks (additive)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.type !== 'spark') continue;

        const k = Math.max(0, p.life / p.maxLife);
        const radius = p.size * (0.4 + k * 0.9);

        ctx.fillStyle = p.color;
        ctx.globalAlpha = k * 0.24;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 2.4, 0, TAU);
        ctx.fill();

        ctx.globalAlpha = k;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

function drawPopups() {
    if (!popups.length) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 15px Orbitron, "Trebuchet MS", sans-serif';
    ctx.lineJoin = 'round';

    for (let i = 0; i < popups.length; i++) {
        const popup = popups[i];
        const k = Math.max(0, popup.life / popup.maxLife);
        ctx.globalAlpha = Math.min(1, k * 2.4);
        ctx.shadowColor = popup.color;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(5, 8, 24, 0.65)';
        ctx.strokeText(popup.text, popup.x, popup.y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(popup.text, popup.x, popup.y);
    }
    ctx.restore();
}

function drawLossFlash() {
    if (lossFlash <= 0.01) return;
    const g = ctx.createLinearGradient(0, H - 150, 0, H);
    g.addColorStop(0, 'rgba(244, 63, 94, 0)');
    g.addColorStop(1, `rgba(244, 63, 94, ${(0.32 * lossFlash).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 150, W, 150);
}

function draw(t) {
    ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    drawBackground(t);

    // Subtle impact shake for the foreground layer only
    let shakeX = 0;
    let shakeY = 0;
    if (shake > 0.05 && !reduceMotion) {
        shakeX = (Math.random() * 2 - 1) * shake * 0.8;
        shakeY = (Math.random() * 2 - 1) * shake * 0.6;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);

    drawBricks(t);
    if (paddle) drawPaddle(t);
    if (state !== 'gameover') {
        drawTrail();
        drawBall(t);
    }
    drawRings();
    drawParticles();
    drawPopups();

    ctx.restore();
    drawLossFlash();
}

// ---------- Main loop ----------
function gameLoop(now) {
    const elapsed = (now - lastTime) / (1000 / 60);
    lastTime = now;
    const dt = Math.min(Math.max(elapsed, 0.01), 2.5); // clamp after tab switches

    update(dt);
    draw(now);
    requestAnimationFrame(gameLoop);
}

// ---------- Input ----------
const controlChipLabel = document.getElementById('controlChipLabel');
const controlInstruction = document.getElementById('controlInstruction');

function updateControlHint(pointerType) {
    const isTouch = pointerType
        ? pointerType !== 'mouse'
        : (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    if (!isTouch || !controlChipLabel || !controlInstruction) return;

    controlChipLabel.textContent = 'Touch';
    controlInstruction.textContent = 'Drag to steer the paddle';
    canvas.setAttribute('aria-label', 'Breakout playfield. Drag on the board to steer the paddle and break all the bricks.');
}

function movePaddleToClientX(clientX) {
    if (!paddle) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;

    // Map viewport pixels to the canvas' 800×600 coordinate space (handles CSS scaling)
    const x = ((clientX - rect.left) / rect.width) * W;
    paddle.targetX = clamp(x - paddle.width / 2, 0, W - paddle.width);
}

canvas.addEventListener('pointermove', (event) => {
    if (state === 'gameover') return;
    movePaddleToClientX(event.clientX);
});

canvas.addEventListener('pointerdown', (event) => {
    if (state === 'gameover') return;
    updateControlHint(event.pointerType);
    movePaddleToClientX(event.clientX);

    // Touch/pen: capture the pointer so dragging keeps steering even outside the canvas
    if (event.pointerType !== 'mouse' && typeof canvas.setPointerCapture === 'function') {
        try {
            canvas.setPointerCapture(event.pointerId);
        } catch (error) {
            // Ignore pointer-capture failures; normal pointermove events still work
        }
    }
});

restartBtn.addEventListener('click', initGame);
playAgainBtn.addEventListener('click', initGame);

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) lastTime = performance.now();
});

window.addEventListener('pageshow', () => {
    lastTime = performance.now();
});

// ---------- Boot ----------
updateControlHint();
createStars();
initGame();
requestAnimationFrame(gameLoop);






