// =========================================
// 1. FIREBASE ENDPOINT CONFIGURATION
// =========================================
const FIREBASE_DB_URL = "https://airsense-iot-a9d77-default-rtdb.firebaseio.com";
const endpoint = `${FIREBASE_DB_URL}/airsense.json`;

// =========================================
// 2. SERVICE WORKER & LIVE CLOCK
// =========================================
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
}

function updateClock() {
    const now = new Date();
    document.getElementById('live-clock').innerText = now.toLocaleTimeString();
}
setInterval(updateClock, 1000);
updateClock();

// =========================================
// 3. BACKGROUND PARTICLE ENGINE
// =========================================
const bgCanvas = document.getElementById('bg-particles');
const bgCtx = bgCanvas.getContext('2d');
let particles = [];
let particleSpeedMultiplier = 1;

function resizeBgCanvas() {
    bgCanvas.width = window.innerWidth;
    bgCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeBgCanvas);
resizeBgCanvas();

for (let i = 0; i < 38; i++) {
    particles.push({
        x: Math.random() * bgCanvas.width,
        y: Math.random() * bgCanvas.height,
        r: Math.random() * 1.8 + 0.6,
        vx: (Math.random() - 0.5) * 0.35,
        vy: -Math.random() * 0.45 - 0.15,
        alpha: Math.random() * 0.45 + 0.15
    });
}

function animateBgParticles() {
    bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    const isAlert = document.body.classList.contains('bg-alert-state');
    const isCyber = document.body.classList.contains('theme-cyber');

    particles.forEach(p => {
        p.x += p.vx * particleSpeedMultiplier;
        p.y += p.vy * particleSpeedMultiplier;

        if (p.y < -10) {
            p.y = bgCanvas.height + 10;
            p.x = Math.random() * bgCanvas.width;
        }
        if (p.x < -10) p.x = bgCanvas.width + 10;
        if (p.x > bgCanvas.width + 10) p.x = -10;

        bgCtx.beginPath();
        bgCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        if (isAlert) {
            bgCtx.fillStyle = `rgba(239, 68, 68, ${p.alpha})`;
        } else if (isCyber) {
            bgCtx.fillStyle = `rgba(16, 185, 129, ${p.alpha})`;
        } else {
            bgCtx.fillStyle = `rgba(56, 189, 248, ${p.alpha})`;
        }
        bgCtx.fill();
    });

    requestAnimationFrame(animateBgParticles);
}
animateBgParticles();

// =========================================
// 4. THEME & TAB NAVIGATION
// =========================================
const themeButtons = document.querySelectorAll('.theme-btn');
const savedTheme = localStorage.getItem('bgTheme') || 'theme-aurora';

function applyTheme(themeName) {
    document.body.classList.remove('theme-aurora', 'theme-cyber', 'theme-minimal');
    document.body.classList.add(themeName);
    themeButtons.forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-theme') === themeName);
    });
    localStorage.setItem('bgTheme', themeName);
}
applyTheme(savedTheme);

themeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        applyTheme(btn.getAttribute('data-theme'));
    });
});

const navButtons = document.querySelectorAll('.nav-btn');
const views = document.querySelectorAll('.view');

navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        navButtons.forEach(b => b.classList.remove('active'));
        views.forEach(v => v.classList.remove('active-view'));

        btn.classList.add('active');
        const targetId = btn.getAttribute('data-target');
        document.getElementById(targetId).classList.add('active-view');
    });
});

// =========================================
// 5. UNIFIED STATE & THRESHOLD SETTINGS
// =========================================
let tempThreshold = parseFloat(localStorage.getItem('tempThreshold')) || 35;
let kwhLimit = parseFloat(localStorage.getItem('kwhLimit')) || 200;
let isTempAlert = false;
let isKwhOverLimit = false;
let isHardwareAlert = false;

// Unified energy & power state shared between TNB card and Breakdown card
let currentLiveWatts = 0;
let syncedTotalKwh = parseFloat(localStorage.getItem('totalKwh')) || 0;
let manualKwhOverride = null; // null = follow Firebase sensor total_kwh
let lastPowerTimestamp = null;

document.getElementById('temp-threshold').value = tempThreshold;
document.getElementById('kwh-limit-input').value = kwhLimit;

function syncBackgroundAlertState() {
    if (isTempAlert || isKwhOverLimit || isHardwareAlert) {
        document.body.classList.add('bg-alert-state');
    } else {
        document.body.classList.remove('bg-alert-state');
    }
}

document.getElementById('save-thresh-btn').addEventListener('click', () => {
    const newThresh = parseFloat(document.getElementById('temp-threshold').value);
    if (!isNaN(newThresh)) {
        tempThreshold = newThresh;
        localStorage.setItem('tempThreshold', tempThreshold);
        alert('Temperature alert threshold set to ' + tempThreshold + '°C');
    }
});

document.getElementById('save-kwh-limit-btn').addEventListener('click', () => {
    const newLimit = parseFloat(document.getElementById('kwh-limit-input').value);
    if (!isNaN(newLimit) && newLimit > 0) {
        kwhLimit = newLimit;
        localStorage.setItem('kwhLimit', kwhLimit);
        renderSyncedEnergyAndTNB(currentLiveWatts, syncedTotalKwh);
        alert('Electricity usage limit set to ' + kwhLimit + ' kWh');
    }
});

// =========================================
// 6. TNB DOMESTIC TARIFF A CALCULATOR & SYNC
// =========================================
function calculateTNBCost(kwh) {
    if (kwh <= 0) {
        return { cost: 0, tierLabel: 'Tier 1 · 21.8 sen/kWh' };
    }

    let remaining = kwh;
    let totalRM = 0;
    let tierLabel = 'Tier 1 · 21.8 sen/kWh';

    // Block 1: First 200 kWh (1 - 200) @ RM 0.218
    const b1 = Math.min(remaining, 200);
    totalRM += b1 * 0.218;
    remaining -= b1;

    // Block 2: Next 100 kWh (201 - 300) @ RM 0.334
    if (remaining > 0) {
        tierLabel = 'Tier 2 · 33.4 sen/kWh';
        const b2 = Math.min(remaining, 100);
        totalRM += b2 * 0.334;
        remaining -= b2;
    }

    // Block 3: Next 300 kWh (301 - 600) @ RM 0.516
    if (remaining > 0) {
        tierLabel = 'Tier 3 · 51.6 sen/kWh';
        const b3 = Math.min(remaining, 300);
        totalRM += b3 * 0.516;
        remaining -= b3;
    }

    // Block 4: Next 300 kWh (601 - 900) @ RM 0.546
    if (remaining > 0) {
        tierLabel = 'Tier 4 · 54.6 sen/kWh';
        const b4 = Math.min(remaining, 300);
        totalRM += b4 * 0.546;
        remaining -= b4;
    }

    // Block 5: Above 900 kWh (901+) @ RM 0.571
    if (remaining > 0) {
        tierLabel = 'Tier 5 · 57.1 sen/kWh';
        totalRM += remaining * 0.571;
    }

    const finalBill = Math.max(3.00, totalRM);
    return { cost: finalBill, tierLabel };
}

function renderSyncedEnergyAndTNB(currentWatts = 0, activeKwh = 0) {
    currentLiveWatts = currentWatts;
    syncedTotalKwh = activeKwh;
    localStorage.setItem('totalKwh', syncedTotalKwh);

    const tnb = calculateTNBCost(syncedTotalKwh);

    // Sync TNB Card readouts
    document.getElementById('kwh-value').innerHTML = `${syncedTotalKwh.toFixed(3)} <small>kWh</small>`;
    document.getElementById('rm-value').innerText = `RM ${tnb.cost.toFixed(2)}`;
    document.getElementById('tnb-tier-badge').innerText = tnb.tierLabel;

    // Sync Energy Usage Breakdown card readouts with the exact same values
    document.getElementById('totPower').textContent = `${Math.round(currentWatts)} W`;
    document.getElementById('totEnergy').textContent = `${syncedTotalKwh.toFixed(3)} kWh`;

    // 30-day projection at current total wattage
    const projectedMonthlyKwh = (currentWatts / 1000) * 24 * 30;
    const projectedTnb = calculateTNBCost(projectedMonthlyKwh);
    document.getElementById('monthly-est-value').innerText = `RM ${projectedTnb.cost.toFixed(2)}`;

    // Quota Bar & Over-Limit Warning Evaluation
    const pct = (syncedTotalKwh / kwhLimit) * 100;
    const clampedPct = Math.min(100, pct);
    const barFill = document.getElementById('quota-bar-fill');
    const powerCard = document.getElementById('power-card');
    const energyCard = document.getElementById('zone-energy-card');
    const energyRow = document.getElementById('energy-metric-row');
    const overlimitBanner = document.getElementById('kwh-overlimit-banner');
    const overlimitText = document.getElementById('kwh-overlimit-text');

    barFill.style.width = `${clampedPct}%`;
    document.getElementById('quota-label').innerText = `Usage Quota: ${pct.toFixed(1)}%`;
    document.getElementById('quota-limit-display').innerText = `Limit: ${kwhLimit} kWh`;

    if (syncedTotalKwh > kwhLimit) {
        isKwhOverLimit = true;
        const excess = (syncedTotalKwh - kwhLimit).toFixed(3);
        barFill.classList.add('overlimit');
        powerCard.classList.add('alert');
        energyCard.classList.add('alert');
        energyRow.classList.add('overlimit-row');
        overlimitBanner.style.display = 'flex';
        overlimitText.innerText = `Used ${syncedTotalKwh.toFixed(3)} kWh (+${excess} kWh over your ${kwhLimit} kWh limit)`;
    } else {
        isKwhOverLimit = false;
        barFill.classList.remove('overlimit');
        powerCard.classList.remove('alert');
        energyCard.classList.remove('alert');
        energyRow.classList.remove('overlimit-row');
        overlimitBanner.style.display = 'none';
    }
    syncBackgroundAlertState();
}
renderSyncedEnergyAndTNB(0, syncedTotalKwh);

document.getElementById('apply-kwh-btn').addEventListener('click', () => {
    const val = parseFloat(document.getElementById('manual-kwh-input').value);
    if (!isNaN(val) && val >= 0) {
        manualKwhOverride = val;
        renderSyncedEnergyAndTNB(currentLiveWatts, val);
    }
});

document.getElementById('reset-kwh-btn').addEventListener('click', () => {
    manualKwhOverride = null;
    syncedTotalKwh = 0;
    lastPowerTimestamp = null;
    localStorage.setItem('totalKwh', 0);
    document.getElementById('manual-kwh-input').value = '';
    renderSyncedEnergyAndTNB(currentLiveWatts, 0);
    refreshDashboard();
});

// =========================================
// 7. RADIAL GAUGES & SPARKLINE CHARTS
// =========================================
const CIRCUMFERENCE = 2 * Math.PI * 50;
const tempHistory = [];
const humHistory = [];
const wattHistory = [];
const MAX_POINTS = 18;

function setGaugeProgress(ringId, value, min, max) {
    const ring = document.getElementById(ringId);
    const clamped = Math.max(min, Math.min(max, value));
    const percent = (clamped - min) / (max - min);
    const offset = CIRCUMFERENCE - (percent * CIRCUMFERENCE);
    ring.style.strokeDashoffset = offset;
}

function drawSparkline(canvasId, data, strokeColor, fillColor) {
    const canvas = document.getElementById(canvasId);
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (data.length < 2) return;

    const min = Math.min(...data) - 1;
    const max = Math.max(...data) + 1;
    const stepX = w / (MAX_POINTS - 1);

    ctx.beginPath();
    data.forEach((val, idx) => {
        const x = idx * stepX;
        const y = h - ((val - min) / (max - min)) * (h - 6) - 3;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.lineTo((data.length - 1) * stepX, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
}

function updatePrimaryGauges(hallTemp, hallHum, totalWatts, resolvedKwh) {
    if (hallTemp !== undefined && hallTemp !== null && !isNaN(Number(hallTemp))) {
        const numTemp = Number(hallTemp);
        document.getElementById('temp-value').innerHTML = `${numTemp.toFixed(1)}<span class="unit">°C</span>`;
        setGaugeProgress('temp-ring', numTemp, 0, 100);

        tempHistory.push(numTemp);
        if (tempHistory.length > MAX_POINTS) tempHistory.shift();
        drawSparkline('temp-sparkline', tempHistory, '#f97316', 'rgba(249, 115, 22, 0.12)');
    }

    if (hallHum !== undefined && hallHum !== null && !isNaN(Number(hallHum))) {
        const numHum = Number(hallHum);
        document.getElementById('hum-value').innerHTML = `${Math.round(numHum)}<span class="unit">%</span>`;
        setGaugeProgress('hum-ring', numHum, 0, 100);

        humHistory.push(numHum);
        if (humHistory.length > MAX_POINTS) humHistory.shift();
        drawSparkline('hum-sparkline', humHistory, '#38bdf8', 'rgba(56, 189, 248, 0.12)');
    }

    const numWatts = Number(totalWatts) || 0;
    document.getElementById('watt-value').innerHTML = `${Math.round(numWatts)}<span class="unit">W</span>`;
    setGaugeProgress('watt-ring', numWatts, 0, 1500);

    // Determine synced kWh: Manual Override > Firebase total_kwh > Local Integration
    let finalKwh = syncedTotalKwh;
    if (manualKwhOverride !== null) {
        finalKwh = manualKwhOverride;
    } else if (resolvedKwh !== undefined && resolvedKwh !== null && !isNaN(Number(resolvedKwh))) {
        finalKwh = Number(resolvedKwh);
    } else {
        const now = Date.now();
        if (lastPowerTimestamp !== null) {
            const elapsedHours = (now - lastPowerTimestamp) / 3600000;
            finalKwh += (numWatts * elapsedHours) / 1000;
        }
        lastPowerTimestamp = now;
    }

    renderSyncedEnergyAndTNB(numWatts, finalKwh);

    wattHistory.push(numWatts);
    if (wattHistory.length > MAX_POINTS) wattHistory.shift();
    drawSparkline('watt-sparkline', wattHistory, '#facc15', 'rgba(250, 204, 21, 0.12)');
}

// =========================================
// 8. FULL DATA RENDERER (SYNCED ACROSS ALL CARDS)
// =========================================
function applyAirSensePayload(d) {
    if (!d) return;

    const banner = document.getElementById('statusBanner');
    const bannerIcon = document.getElementById('banner-icon');
    const bannerTitle = document.getElementById('banner-title');
    const bannerText = document.getElementById('banner-text');

    if (d.alert) {
        isHardwareAlert = true;
        banner.className = 'comfort-banner alert-on';
        bannerIcon.textContent = '🚨';
        bannerTitle.textContent = 'Hardware Alert Active';
        bannerText.textContent = 'THRESHOLD ALERT ACTIVE — Relay / Alarm Triggered';
    } else {
        isHardwareAlert = false;
        banner.className = 'comfort-banner';
        bannerIcon.textContent = '✅';
        bannerTitle.textContent = 'System Status';
        bannerText.textContent = 'Connected to Firebase Realtime Database — All Zones Normal';
    }

    // Zones: Hall, Room 1, Room 2
    const z = d.zones || {};
    const hallTemp = z.hall?.temp_c;
    const hallHum = z.hall?.hum_pct;
    const rm1Temp = z.room1?.temp_c;
    const rm2Temp = z.room2?.temp_c;

    document.getElementById('hallClimate').textContent = `${hallTemp ?? '--'}°C / ${hallHum ?? '--'}%`;
    document.getElementById('hallLight').textContent = `${z.hall?.light_pct ?? '--'}% / ${z.hall?.led_pct ?? '--'}%`;
    document.getElementById('hallAir').textContent = `${z.hall?.mq_raw ?? '--'} / ${z.hall?.vent_open ? 'OPEN' : 'CLSD'}`;

    document.getElementById('rm1Climate').textContent = `${rm1Temp ?? '--'}°C / ${z.room1?.hum_pct ?? '--'}%`;
    document.getElementById('rm1Light').textContent = `${z.room1?.light_pct ?? '--'}% / ${z.room1?.led_pct ?? '--'}%`;
    document.getElementById('rm1Air').textContent = `${z.room1?.mq_raw ?? '--'} / ${z.room1?.vent_open ? 'OPEN' : 'CLSD'}`;

    document.getElementById('rm2Climate').textContent = `${rm2Temp ?? '--'}°C / ${z.room2?.hum_pct ?? '--'}%`;
    document.getElementById('rm2Light').textContent = `${z.room2?.light_pct ?? '--'}% / ${z.room2?.led_pct ?? '--'}%`;
    document.getElementById('rm2Air').textContent = `${z.room2?.mq_raw ?? '--'} / ${z.room2?.vent_open ? 'OPEN' : 'CLSD'}`;

    // Sync Temperature Alert across Hall Gauge & All Zone Cards
    const hallOver = hallTemp !== undefined && Number(hallTemp) >= tempThreshold;
    const rm1Over = rm1Temp !== undefined && Number(rm1Temp) >= tempThreshold;
    const rm2Over = rm2Temp !== undefined && Number(rm2Temp) >= tempThreshold;

    document.getElementById('temp-card').classList.toggle('alert', hallOver);
    document.getElementById('zone-hall-card').classList.toggle('alert', hallOver);
    document.getElementById('zone-rm1-card').classList.toggle('alert', rm1Over);
    document.getElementById('zone-rm2-card').classList.toggle('alert', rm2Over);

    isTempAlert = hallOver || rm1Over || rm2Over;
    syncBackgroundAlertState();

    // Air Filtration & Fan
    const f = d.filtration || {};
    document.getElementById('pmValues').textContent = `${f.pm2_5 ?? '--'} / ${f.pm10 ?? '--'} µg/m³`;
    document.getElementById('fanPct').textContent = `${f.fan_pct ?? '--'}%`;

    const fanSpinner = document.getElementById('fan-spinner');
    if (Number(f.fan_pct) > 0) {
        fanSpinner.classList.add('spinning');
        particleSpeedMultiplier = 2.8;
    } else {
        fanSpinner.classList.remove('spinning');
        particleSpeedMultiplier = 1;
    }

    // Energy Usage Breakdown (Synced with Total Power & TNB Card)
    const e = d.energy || {};
    const r1W = Number(e.room1?.w) || 0;
    const r2W = Number(e.room2?.w) || 0;
    const resolvedTotalW = (e.total_w !== undefined && e.total_w !== null)
        ? Number(e.total_w)
        : (r1W + r2W);

    document.getElementById('r1Energy').textContent = `${e.room1?.w ?? '--'} W (${e.room1?.v ?? '--'}V, ${e.room1?.a ?? '--'}A)`;
    document.getElementById('r2Energy').textContent = `${e.room2?.w ?? '--'} W (${e.room2?.v ?? '--'}V, ${e.room2?.a ?? '--'}A)`;

    // Update Gauges, Total Power, Total Energy & TNB Bill in complete sync
    updatePrimaryGauges(hallTemp, hallHum, resolvedTotalW, e.total_kwh);
}

// =========================================
// 9. FIREBASE REST POLLING LOOP
// =========================================
async function refreshDashboard() {
    if (document.getElementById('demo-toggle').checked) return;

    const badge = document.getElementById('connection-status');
    const statusText = document.getElementById('status-text');

    try {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        if (!d) return;

        badge.classList.add('active');
        statusText.innerText = 'Firebase Live';
        applyAirSensePayload(d);
    } catch (err) {
        badge.classList.remove('active');
        statusText.innerText = 'Offline';
        const banner = document.getElementById('statusBanner');
        banner.className = 'comfort-banner';
        document.getElementById('banner-icon').textContent = '⚠️';
        document.getElementById('banner-text').textContent = `Fetch error: ${err.message}`;
    }
}

refreshDashboard();
setInterval(refreshDashboard, 3000);

// =========================================
// 10. LIVE DEMO MODE & PWA INSTALL
// =========================================
let demoInterval = null;

document.getElementById('demo-toggle').addEventListener('change', (e) => {
    const badge = document.getElementById('connection-status');
    const statusText = document.getElementById('status-text');

    if (e.target.checked) {
        badge.classList.add('active');
        statusText.innerText = 'Live Demo';
        lastPowerTimestamp = Date.now();

        const runSimStep = () => {
            const r1w = Math.round(45 + Math.random() * 20);
            const r2w = Math.round(60 + Math.random() * 25);
            const simPayload = {
                alert: false,
                zones: {
                    hall: { temp_c: +(29.5 + Math.random() * 1.5).toFixed(1), hum_pct: 82, light_pct: 61, led_pct: 0, mq_raw: 12, vent_open: false },
                    room1: { temp_c: +(31.0 + Math.random() * 1.2).toFixed(1), hum_pct: 45, light_pct: 41, led_pct: 0, mq_raw: 88, vent_open: false },
                    room2: { temp_c: +(28.8 + Math.random() * 1.1).toFixed(1), hum_pct: 52, light_pct: 36, led_pct: 0, mq_raw: 15, vent_open: false }
                },
                filtration: { pm2_5: 3, pm10: 5, fan_pct: 24 },
                energy: {
                    room1: { w: r1w, v: 238.8, a: +(r1w / 238.8).toFixed(2) },
                    room2: { w: r2w, v: 239.0, a: +(r2w / 239.0).toFixed(2) },
                    total_w: r1w + r2w,
                    total_kwh: 1.425
                }
            };
            applyAirSensePayload(simPayload);
        };

        runSimStep();
        demoInterval = setInterval(runSimStep, 2000);
    } else {
        clearInterval(demoInterval);
        lastPowerTimestamp = null;
        refreshDashboard();
    }
});

let deferredPrompt;
const installBtn = document.getElementById('install-pwa-btn');

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.style.display = 'block';
});

installBtn.addEventListener('click', async () => {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            installBtn.style.display = 'none';
        }
        deferredPrompt = null;
    }
});