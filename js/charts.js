/* ==========================================================================
   EduPulse — Interactive Chart Engine (Chart.js + SVG Sparkline & Heatmap)
   ========================================================================== */

window.EduPulseCharts = (function () {
  let tooltipEl = null;
  const chartInstances = {};

  function ensureTooltip() {
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.className = 'chart-tooltip';
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }

  function showTooltip(x, y, html) {
    const tip = ensureTooltip();
    tip.innerHTML = html;
    tip.classList.add('visible');
    const pad = 14;
    const rect = tip.getBoundingClientRect();
    let left = x + pad;
    let top = y - rect.height / 2;
    if (left + rect.width > window.innerWidth - 12) {
      left = x - rect.width - pad;
    }
    if (top < 12) top = 12;
    if (top + rect.height > window.innerHeight - 12) {
      top = window.innerHeight - rect.height - 12;
    }
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.remove('visible');
  }

  function destroyChart(containerId) {
    if (chartInstances[containerId]) {
      chartInstances[containerId].destroy();
      delete chartInstances[containerId];
    }
  }

  function createCanvas(container) {
    container.innerHTML = '';
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);
    return canvas;
  }

  function renderLineChart(containerId, config) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const { labels = [], series = [], min = 0, max = 100, unit = '%' } = config;
    destroyChart(containerId);

    if (typeof window.Chart !== 'undefined') {
      const canvas = createCanvas(container);
      const datasets = series.map((s) => ({
        label: s.name,
        data: s.data,
        borderColor: s.color,
        backgroundColor: s.fill || 'transparent',
        fill: Boolean(s.fill),
        tension: 0.35,
        borderWidth: 2.4,
        pointRadius: 3.5,
        pointHoverRadius: 5.5,
        pointBackgroundColor: '#ffffff',
        pointBorderColor: s.color,
        pointBorderWidth: 2
      }));

      chartInstances[containerId] = new window.Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0b1b30',
              padding: 10,
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y}${unit}`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: '#5e6e85', font: { size: 11 } }
            },
            y: {
              min,
              max,
              grid: { color: '#e5eaf0' },
              ticks: {
                color: '#5e6e85',
                font: { size: 11 },
                callback: (val) => `${val}${unit}`
              }
            }
          }
        }
      });
      return;
    }

    container.innerHTML = `<div class="empty-state">Chart.js unavailable.</div>`;
  }

  function renderBarChart(containerId, config) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const { labels = [], series = [], max = 100, unit = '%' } = config;
    destroyChart(containerId);

    if (typeof window.Chart !== 'undefined') {
      const canvas = createCanvas(container);
      const datasets = series.map((s) => ({
        label: s.name,
        data: s.data,
        backgroundColor: s.color,
        borderRadius: 4,
        maxBarThickness: 28
      }));

      chartInstances[containerId] = new window.Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0b1b30',
              padding: 10,
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y}${unit}`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: '#3b4a60', font: { size: 11, weight: '600' } }
            },
            y: {
              min: 0,
              max,
              grid: { color: '#e5eaf0' },
              ticks: {
                color: '#5e6e85',
                font: { size: 11 },
                callback: (val) => `${val}${unit}`
              }
            }
          }
        }
      });
      return;
    }

    container.innerHTML = `<div class="empty-state">Chart.js unavailable.</div>`;
  }

  function renderDonutChart(containerId, config) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const { segments = [], centerValue = '0%', centerLabel = 'Cohort' } = config;
    const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
    destroyChart(containerId);

    const legendHtml = segments
      .map((seg) => {
        const pct = Math.round((seg.value / total) * 100);
        return `
          <div style="display:flex;flex-direction:column;gap:4px;padding:7px 10px;background:var(--bg-app);border:1px solid var(--border);border-radius:var(--radius-md);">
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;">
              <span style="display:inline-flex;align-items:center;gap:7px;color:#3b4a60;font-weight:500;">
                <span style="width:9px;height:9px;border-radius:2px;background:${seg.color};display:inline-block;"></span>
                ${seg.label}
              </span>
              <span class="mono" style="font-weight:700;color:#0f1b2d;">${seg.value} <span style="color:#5e6e85;font-weight:500;">(${pct}%)</span></span>
            </div>
            <div style="height:4px;background:#dce2ea;border-radius:999px;overflow:hidden;">
              <div style="width:${pct}%;height:100%;background:${seg.color};border-radius:999px;"></div>
            </div>
          </div>`;
      })
      .join('');

    const chartId = `${containerId}__canvas`;
    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;height:100%;">
        <div style="position:relative;width:166px;height:166px;margin:0 auto;">
          <canvas id="${chartId}"></canvas>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;">
            <div class="tabular" style="font-family:var(--font-display);font-size:21px;font-weight:800;color:#0f1b2d;line-height:1.1;">${centerValue}</div>
            <div style="font-size:11px;color:#5e6e85;font-weight:600;margin-top:2px;">${centerLabel}</div>
          </div>
        </div>
        <div style="flex:1;min-width:190px;display:flex;flex-direction:column;gap:8px;">${legendHtml}</div>
      </div>`;

    if (typeof window.Chart !== 'undefined') {
      const canvas = document.getElementById(chartId);
      chartInstances[containerId] = new window.Chart(canvas.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: segments.map((s) => s.label),
          datasets: [
            {
              data: segments.map((s) => s.value),
              backgroundColor: segments.map((s) => s.color),
              borderWidth: 2,
              borderColor: '#ffffff'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          cutout: '72%',
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0b1b30',
              padding: 8
            }
          }
        }
      });
    }
  }

  function renderSparkline(containerId, values, color = '#0f5c6e') {
    const container = document.getElementById(containerId);
    if (!container || !values || !values.length) return;
    const w = 360;
    const h = 84;
    const pad = 10;
    const min = Math.min(...values) - 5;
    const max = Math.max(...values) + 5;
    const pts = values.map((v, i) => {
      const x = pad + (i * (w - pad * 2)) / Math.max(1, values.length - 1);
      const y = pad + (h - pad * 2) - ((v - min) / Math.max(1, max - min)) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    container.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:84px;overflow:visible;">
        <polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(' ')}" />
        ${pts
          .map((pt, i) => {
            const [x, y] = pt.split(',');
            return `<circle cx="${x}" cy="${y}" r="3.4" fill="#fff" stroke="${color}" stroke-width="2"><title>Point ${i + 1}: ${values[i]}%</title></circle>`;
          })
          .join('')}
      </svg>`;
  }

    function renderHeatmap(containerId, matrix) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!matrix || !matrix.days || !matrix.slots) {
      container.innerHTML =
        '<div class="empty-state">No heatmap data available.</div>';
      return;
    }

    function getHeatColor(val) {
      if (val >= 88) return { bg: '#0f5c6e', color: '#ffffff' };
      if (val >= 80) return { bg: '#1494a6', color: '#ffffff' };
      if (val >= 72) return { bg: '#99dce5', color: '#0b2b36' };
      if (val >= 62) return { bg: '#d4f1f5', color: '#0f3f4c' };
      return { bg: '#edf1f6', color: '#3b4a60' };
    }

    let html = '<div class="heatmap-wrap"><div class="heatmap-grid">';
    html += '<div></div>';

    matrix.days.forEach((day) => {
      html += `<div class="heatmap-header">${day}</div>`;
    });

    matrix.slots.forEach((slot) => {
      html += `<div class="heatmap-row-label">${slot.label}</div>`;

      slot.values.forEach((val, dIdx) => {
        if (val === null || val === undefined || val === '') {
          html += `
            <div class="heatmap-cell"
                 data-day="${matrix.days[dIdx]}"
                 data-slot="${slot.label}"
                 data-val=""
                 style="background:#f1f3f6;color:#9aa3af;">
              —
            </div>`;
          return;
        }

        const value = Number(val);
        const style = getHeatColor(value);

        html += `
          <div class="heatmap-cell"
               data-day="${matrix.days[dIdx]}"
               data-slot="${slot.label}"
               data-val="${value}"
               style="background:${style.bg};color:${style.color};">
            ${value}%
          </div>`;
      });
    });

    html += '</div></div>';
    container.innerHTML = html;

    container.querySelectorAll('.heatmap-cell').forEach((cell) => {
      cell.addEventListener('mousemove', (e) => {
        const day = cell.getAttribute('data-day');
        const slot = cell.getAttribute('data-slot');
        const val = cell.getAttribute('data-val');

        const message = val
          ? `<strong>${day} • ${slot}</strong><br>Average Attention: <strong>${val}%</strong>`
          : `<strong>${day} • ${slot}</strong><br>No records available`;

        showTooltip(e.clientX, e.clientY, message);
      });

      cell.addEventListener('mouseleave', hideTooltip);
    });
  }

  return {
    renderLineChart,
    renderBarChart,
    renderDonutChart,
    renderSparkline,
    renderHeatmap
  };
})();