// =========================================
// 1. FIREBASE ENDPOINT CONFIGURATION
// =========================================
const FIREBASE_DB_URL = "https://airsense-iot-a9d77-default-rtdb.firebaseio.com";
const endpoint = `${FIREBASE_DB_URL}/airsense.json`;

const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
};
const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
};

// =========================================
// 2. SERVICE WORKER & LIVE CLOCK
// =========================================
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
}

function updateClock() {
    const now = new Date();
    setText('live-clock', now.toLocaleTimeString());
}
setInterval(updateClock, 1000);
updateClock();

// =========================================
// 3. BACKGROUND PARTICLE ENGINE
// =========================================
const bgCanvas = document.getElementById('bg-particles');
const bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
let particles = [];
let particleSpeedMultiplier = 1;

function resizeBgCanvas() {
    if (!bgCanvas) return;
    bgCanvas.width = window.innerWidth;
    bgCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeBgCanvas);
resizeBgCanvas();

if (bgCanvas && bgCtx) {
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
}

// =========================================
// 4. THEME & TAB NAVIGATION (DESKTOP + MOBILE)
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
        const targetId = btn.getAttribute('data-target');

        navButtons.forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-target') === targetId);
        });
        views.forEach(v => v.classList.remove('active-view'));

        const targetEl = document.getElementById(targetId);
        if (targetEl) targetEl.classList.add('active-view');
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

let currentLiveWatts = 0;
let syncedTotalKwh = parseFloat(localStorage.getItem('totalKwh')) || 0;
let manualKwhOverride = null;
let lastPowerTimestamp = null;

let selectedZoneKey = 'hall';
let latestZoneSnapshots = {
    hall: { label: 'Hall', icon: '🏠', data: {}, energy: null },
    kitchen: { label: 'Kitchen', icon: '🍳', data: {}, energy: null },
    room: { label: 'Room', icon: '🛏️', data: {}, energy: null }
};

const tempInput = document.getElementById('temp-threshold');
const kwhInput = document.getElementById('kwh-limit-input');
if (tempInput) tempInput.value = tempThreshold;
if (kwhInput) kwhInput.value = kwhLimit;

function syncBackgroundAlertState() {
    if (isTempAlert || isKwhOverLimit || isHardwareAlert) {
        document.body.classList.add('bg-alert-state');
    } else {
        document.body.classList.remove('bg-alert-state');
    }
}

document.getElementById('save-thresh-btn')?.addEventListener('click', () => {
    const newThresh = parseFloat(document.getElementById('temp-threshold').value);
    if (!isNaN(newThresh)) {
        tempThreshold = newThresh;
        localStorage.setItem('tempThreshold', tempThreshold);
        renderSelectedZoneDetail();
        alert('Temperature alert threshold set to ' + tempThreshold + '°C');
    }
});

document.getElementById('save-kwh-limit-btn')?.addEventListener('click', () => {
    const newLimit = parseFloat(document.getElementById('kwh-limit-input').value);
    if (!isNaN(newLimit) && newLimit > 0) {
        kwhLimit = newLimit;
        localStorage.setItem('kwhLimit', kwhLimit);
        renderSyncedEnergyAndTNB(currentLiveWatts, syncedTotalKwh);
        alert('Electricity usage limit set to ' + kwhLimit + ' kWh');
    }
});

// =========================================
// 6. CLICKABLE ZONE SELECTION & DETAIL VIEW
// =========================================
function renderSelectedZoneDetail() {
    const zoneObj = latestZoneSnapshots[selectedZoneKey];
    if (!zoneObj) return;

    const d = zoneObj.data || {};
    const temp = d.temp_c;
    const hum = d.hum_pct;
    const light = d.light_pct;
    const led = d.led_pct;
    const mq = d.mq_raw;
    const vent = d.vent_open ? 'OPEN' : 'CLSD';

    setText('detail-zone-icon', zoneObj.icon);
    setText('detail-zone-name', `${zoneObj.label} — Detailed Telemetry`);
    setText('detail-climate', `${temp ?? '--'}°C / ${hum ?? '--'}%`);
    setText('detail-light', `${light ?? '--'}% / ${led ?? '--'}%`);
    setText('detail-air', `${mq ?? '--'} / ${vent}`);

    const powerRow = document.getElementById('detail-power-row');
    if (powerRow) {
        if (zoneObj.energy && zoneObj.energy.w !== undefined) {
            powerRow.style.display = 'flex';
            setText('detail-power', `${zoneObj.energy.w} W (${zoneObj.energy.v ?? '--'}V, ${zoneObj.energy.a ?? '--'}A)`);
        } else {
            powerRow.style.display = 'none';
        }
    }

    const statusPill = document.getElementById('detail-zone-status');
    if (statusPill) {
        const isOverTemp = temp !== undefined && Number(temp) >= tempThreshold;
        if (isOverTemp) {
            statusPill.textContent = `High Temp (≥${tempThreshold}°C)`;
            statusPill.classList.add('alert');
        } else {
            statusPill.textContent = 'Normal';
            statusPill.classList.remove('alert');
        }
    }
}

document.querySelectorAll('.zone-trigger-card').forEach(card => {
    const activateZone = () => {
        selectedZoneKey = card.getAttribute('data-zone');
        document.querySelectorAll('.zone-trigger-card').forEach(c => c.classList.remove('active-zone'));
        card.classList.add('active-zone');
        renderSelectedZoneDetail();
    };
    card.addEventListener('click', activateZone);
    card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateZone();
        }
    });
});

// =========================================
// 7. TNB DOMESTIC TARIFF A CALCULATOR & SYNC
// =========================================
function calculateTNBCost(kwh) {
    if (kwh <= 0) {
        return { cost: 0, tierLabel: 'Tier 1 · 21.8 sen/kWh' };
    }

    let remaining = kwh;
    let totalRM = 0;
    let tierLabel = 'Tier 1 · 21.8 sen/kWh';

    const b1 = Math.min(remaining, 200);
    totalRM += b1 * 0.218;
    remaining -= b1;

    if (remaining > 0) {
        tierLabel = 'Tier 2 · 33.4 sen/kWh';
        const b2 = Math.min(remaining, 100);
        totalRM += b2 * 0.334;
        remaining -= b2;
    }

    if (remaining > 0) {
        tierLabel = 'Tier 3 · 51.6 sen/kWh';
        const b3 = Math.min(remaining, 300);
        totalRM += b3 * 0.516;
        remaining -= b3;
    }

    if (remaining > 0) {
        tierLabel = 'Tier 4 · 54.6 sen/kWh';
        const b4 = Math.min(remaining, 300);
        totalRM += b4 * 0.546;
        remaining -= b4;
    }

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

    setHtml('kwh-value', `${syncedTotalKwh.toFixed(3)} <small>kWh</small>`);
    setText('rm-value', `RM ${tnb.cost.toFixed(2)}`);
    setText('tnb-tier-badge', tnb.tierLabel);

    setText('totPower', `${Math.round(currentWatts)} W`);
    setText('totEnergy', `${syncedTotalKwh.toFixed(3)} kWh`);

    const projectedMonthlyKwh = (currentWatts / 1000) * 24 * 30;
    const projectedTnb = calculateTNBCost(projectedMonthlyKwh);
    setText('monthly-est-value', `RM ${projectedTnb.cost.toFixed(2)}`);

    const pct = (syncedTotalKwh / kwhLimit) * 100;
    const clampedPct = Math.min(100, pct);
    const barFill = document.getElementById('quota-bar-fill');
    const powerCard = document.getElementById('power-card');
    const energyCard = document.getElementById('zone-energy-card');
    const energyRow = document.getElementById('energy-metric-row');
    const overlimitBanner = document.getElementById('kwh-overlimit-banner');

    if (barFill) barFill.style.width = `${clampedPct}%`;
    setText('quota-label', `Usage Quota: ${pct.toFixed(1)}%`);
    setText('quota-limit-display', `Limit: ${kwhLimit} kWh`);

    if (syncedTotalKwh > kwhLimit) {
        isKwhOverLimit = true;
        const excess = (syncedTotalKwh - kwhLimit).toFixed(3);
        barFill?.classList.add('overlimit');
        powerCard?.classList.add('alert');
        energyCard?.classList.add('alert');
        energyRow?.classList.add('overlimit-row');
        if (overlimitBanner) overlimitBanner.style.display = 'flex';
        setText('kwh-overlimit-text', `Used ${syncedTotalKwh.toFixed(3)} kWh (+${excess} kWh over your ${kwhLimit} kWh limit)`);
    } else {
        isKwhOverLimit = false;
        barFill?.classList.remove('overlimit');
        powerCard?.classList.remove('alert');
        energyCard?.classList.remove('alert');
        energyRow?.classList.remove('overlimit-row');
        if (overlimitBanner) overlimitBanner.style.display = 'none';
    }
    syncBackgroundAlertState();
}
renderSyncedEnergyAndTNB(0, syncedTotalKwh);

document.getElementById('apply-kwh-btn')?.addEventListener('click', () => {
    const val = parseFloat(document.getElementById('manual-kwh-input').value);
    if (!isNaN(val) && val >= 0) {
        manualKwhOverride = val;
        renderSyncedEnergyAndTNB(currentLiveWatts, val);
    }
});

document.getElementById('reset-kwh-btn')?.addEventListener('click', () => {
    manualKwhOverride = null;
    syncedTotalKwh = 0;
    lastPowerTimestamp = null;
    localStorage.setItem('totalKwh', 0);
    const input = document.getElementById('manual-kwh-input');
    if (input) input.value = '';
    renderSyncedEnergyAndTNB(currentLiveWatts, 0);
    refreshDashboard();
});

// =========================================
// 8. RADIAL GAUGES & SPARKLINE CHARTS
// =========================================
const CIRCUMFERENCE = 2 * Math.PI * 50;
const zoneHistories = { hall: [], kitchen: [], room: [] };
const wattHistory = [];
const MAX_POINTS = 18;

function setGaugeProgress(ringId, value, min, max) {
    const ring = document.getElementById(ringId);
    if (!ring) return;
    const clamped = Math.max(min, Math.min(max, value));
    const percent = (clamped - min) / (max - min);
    const offset = CIRCUMFERENCE - (percent * CIRCUMFERENCE);
    ring.style.strokeDashoffset = offset;
}

function drawSparkline(canvasId, data, strokeColor, fillColor) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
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

function updateZoneCardGauges(zoneKey, zoneData) {
    const temp = zoneData?.temp_c;
    const cardEl = document.getElementById(`card-${zoneKey}`);

    if (temp !== undefined && temp !== null && !isNaN(Number(temp))) {
        const numTemp = Number(temp);
        setHtml(`${zoneKey}-temp-val`, `${numTemp.toFixed(1)}<span class="unit">°C</span>`);
        setGaugeProgress(`${zoneKey}-temp-ring`, numTemp, 0, 100);

        zoneHistories[zoneKey].push(numTemp);
        if (zoneHistories[zoneKey].length > MAX_POINTS) zoneHistories[zoneKey].shift();
        drawSparkline(`${zoneKey}-sparkline`, zoneHistories[zoneKey], '#38bdf8', 'rgba(56, 189, 248, 0.12)');

        if (cardEl) cardEl.classList.toggle('alert', numTemp >= tempThreshold);
        return numTemp >= tempThreshold;
    }
    return false;
}

function updateZoneHumidityGauge(zoneKey, zoneData) {
    const hum = zoneData?.hum_pct;
    if (hum !== undefined && hum !== null && !isNaN(Number(hum))) {
        const numHum = Number(hum);
        setHtml(`${zoneKey}-hum-val`, `${Math.round(numHum)}<span class="unit">%</span>`);
        setGaugeProgress(`${zoneKey}-hum-ring`, numHum, 0, 100);
    }
}

function updateWattageAndEnergy(totalWatts, resolvedKwh) {
    const numWatts = Number(totalWatts) || 0;
    setHtml('watt-value', `${Math.round(numWatts)}<span class="unit">W</span>`);
    setGaugeProgress('watt-ring', numWatts, 0, 1500);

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
// 9. FULL DATA RENDERER (HALL, KITCHEN, ROOM)
// =========================================
function applyAirSensePayload(d) {
    if (!d) return;

    const banner = document.getElementById('statusBanner');

    if (d.alert) {
        isHardwareAlert = true;
        if (banner) banner.className = 'comfort-banner alert-on';
        setText('banner-icon', '🚨');
        setText('banner-title', 'Hardware Alert Active');
        setText('banner-text', 'THRESHOLD ALERT ACTIVE — Relay 1 / Alarm Triggered');
    } else {
        isHardwareAlert = false;
        if (banner) banner.className = 'comfort-banner';
        setText('banner-icon', '✅');
        setText('banner-title', 'System Status');
        setText('banner-text', 'Connected to Firebase Realtime Database — All Areas Normal');
    }

    const z = d.zones || {};
    const e = d.energy || {};

    const hallData = z.hall || {};
    const kitchenData = z.kitchen || z.room1 || {};
    const roomData = z.room || z.room2 || {};

    latestZoneSnapshots.hall.data = hallData;
    latestZoneSnapshots.kitchen.data = kitchenData;
    latestZoneSnapshots.kitchen.energy = e.kitchen || e.room1 || null;
    latestZoneSnapshots.room.data = roomData;
    latestZoneSnapshots.room.energy = e.room || e.room2 || null;

    const hallOver = updateZoneCardGauges('hall', hallData);
    updateZoneHumidityGauge('hall', hallData);

    const kitchenOver = updateZoneCardGauges('kitchen', kitchenData);
    updateZoneHumidityGauge('kitchen', kitchenData);

    const roomOver = updateZoneCardGauges('room', roomData);
    updateZoneHumidityGauge('room', roomData);

    isTempAlert = hallOver || kitchenOver || roomOver;
    syncBackgroundAlertState();

    renderSelectedZoneDetail();

    // Air Filtration & Fan (PM1.0 / PM2.5 / PM10)
    const f = d.filtration || {};
    setText('pmValues', `${f.pm1_0 ?? '--'} / ${f.pm2_5 ?? '--'} / ${f.pm10 ?? '--'} µg/m³`);
    setText('fanPct', `${f.fan_pct ?? '--'}%`);

    const fanSpinner = document.getElementById('fan-spinner');
    if (Number(f.fan_pct) > 0) {
        fanSpinner?.classList.add('spinning');
        particleSpeedMultiplier = 2.8;
    } else {
        fanSpinner?.classList.remove('spinning');
        particleSpeedMultiplier = 1;
    }

    // Energy Usage Breakdown (Synced with Total Power & TNB Card)
    const kitE = e.kitchen || e.room1 || {};
    const rmE = e.room || e.room2 || {};
    const kitW = Number(kitE.w) || 0;
    const rmW = Number(rmE.w) || 0;
    const resolvedTotalW = (e.total_w !== undefined && e.total_w !== null)
        ? Number(e.total_w)
        : (kitW + rmW);

    setText('kitEnergy', `${kitE.w ?? '--'} W (${kitE.v ?? '--'}V, ${kitE.a ?? '--'}A)`);
    setText('rmEnergy', `${rmE.w ?? '--'} W (${rmE.v ?? '--'}V, ${rmE.a ?? '--'}A)`);

    updateWattageAndEnergy(resolvedTotalW, e.total_kwh);

    // Uptime & Last Sync Metadata
    setText('metaInfo', `Uptime: ${d.uptime_ms ?? '--'} ms | Last sync: ${new Date().toLocaleTimeString()}`);
}

// =========================================
// 10. FIREBASE REST POLLING LOOP
// =========================================
async function refreshDashboard() {
    const demoToggle = document.getElementById('demo-toggle');
    if (demoToggle && demoToggle.checked) return;

    const badge = document.getElementById('connection-status');
    const banner = document.getElementById('statusBanner');

    try {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        if (!d) return;

        badge?.classList.add('active');
        setText('status-text', 'Firebase Live');
        applyAirSensePayload(d);
    } catch (err) {
        badge?.classList.remove('active');
        setText('status-text', 'Offline');
        if (banner) banner.className = 'comfort-banner';
        setText('banner-icon', '⚠️');
        setText('banner-text', `Fetch error: ${err.message}`);
    }
}

refreshDashboard();
setInterval(refreshDashboard, 3000);

// =========================================
// 11. LIVE DEMO MODE & PWA INSTALL
// =========================================
let demoInterval = null;
let demoUptime = 12000;

document.getElementById('demo-toggle')?.addEventListener('change', (e) => {
    const badge = document.getElementById('connection-status');

    if (e.target.checked) {
        badge?.classList.add('active');
        setText('status-text', 'Live Demo');
        lastPowerTimestamp = Date.now();

        const runSimStep = () => {
            demoUptime += 2000;
            const kW = Math.round(45 + Math.random() * 20);
            const rW = Math.round(60 + Math.random() * 25);
            const simPayload = {
                alert: false,
                uptime_ms: demoUptime,
                zones: {
                    hall: { temp_c: +(30.3 + (Math.random() - 0.5)).toFixed(1), hum_pct: 85, light_pct: 63, led_pct: 0, mq_raw: 0, vent_open: false },
                    kitchen: { temp_c: +(33.4 + (Math.random() - 0.5)).toFixed(1), hum_pct: 68, light_pct: 72, led_pct: 50, mq_raw: 27, vent_open: true },
                    room: { temp_c: +(27.8 + (Math.random() - 0.5)).toFixed(1), hum_pct: 54, light_pct: 38, led_pct: 0, mq_raw: 8, vent_open: false }
                },
                filtration: { pm1_0: 3, pm2_5: 5, pm10: 5, fan_pct: 24 },
                energy: {
                    kitchen: { w: kW, v: 238.8, a: +(kW / 238.8).toFixed(2) },
                    room: { w: rW, v: 239.0, a: +(rW / 239.0).toFixed(2) },
                    total_w: kW + rW,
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
    if (installBtn) installBtn.style.display = 'block';
});

installBtn?.addEventListener('click', async () => {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted' && installBtn) {
            installBtn.style.display = 'none';
        }
        deferredPrompt = null;
    }
});