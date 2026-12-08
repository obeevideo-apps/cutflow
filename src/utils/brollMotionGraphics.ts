import type { BRollMotionGraphic, EditSegment } from '../types/editor';

function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawEditorialGridBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  segElapsed: number
) {
  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, '#0C111B');
  bgGrad.addColorStop(1, '#070A10');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural grid drifting slowly
  const gridStep = Math.round(Math.min(w, h) * 0.065);
  const drift = (segElapsed * 14) % gridStep;
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -gridStep + drift; x < w + gridStep; x += gridStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = -gridStep + drift; y < h + gridStep; y += gridStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  ctx.restore();

  // Soft vignette
  const rad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.72);
  rad.addColorStop(0, 'rgba(0,0,0,0)');
  rad.addColorStop(1, 'rgba(0,0,0,0.58)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Template 1: Raymond Chin-style Newspaper / Article Cutout with animated yellow highlighter sweep
 */
function drawHeadlineHighlight(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.36);
  const highlightSweep = easeOutCubic((segElapsed - 0.22) / 0.55);
  const subtleDrift = Math.sin(segElapsed * 1.4) * 3;

  const cardW = isPortrait ? w * 0.86 : w * 0.72;
  const cardH = isPortrait ? h * 0.44 : h * 0.58;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.44 : 0.46) + subtleDrift);
  ctx.rotate(-0.022 + (1 - easeOutCubic(segElapsed / 0.4)) * 0.04);
  ctx.scale(0.86 + 0.14 * enter, 0.86 + 0.14 * enter);

  // Paper cutout shadow + crisp off-white editorial paper
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 18;
  drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 10);
  ctx.fillStyle = '#F5F1E6';
  ctx.fill();

  ctx.shadowColor = 'transparent';

  // Newspaper header strip
  const padX = cardW * 0.08;
  const padY = cardH * 0.12;
  const innerW = cardW - padX * 2;
  const topY = -cardH / 2 + padY;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(-cardW / 2 + padX, topY, innerW, 3);
  ctx.fillRect(-cardW / 2 + padX, topY + 6, innerW, 1);

  const kickerSize = Math.max(12, Math.round(cardW * 0.028));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText((mg.kicker || 'EDITORIAL REPORT').toUpperCase(), -cardW / 2 + padX, topY + 16);

  // Main headline text with animated highlighter sweep behind matching line/phrase
  const titleSize = Math.max(20, Math.round(cardW * (isPortrait ? 0.068 : 0.056)));
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  const titleText = mg.title || 'Analisis Data Bisnis';
  const lines = wrapTextLines(ctx, titleText, innerW, 3);
  const lineH = titleSize * 1.28;
  const titleStartY = topY + 16 + kickerSize + cardH * 0.06;
  const hlLower = (mg.highlight_text || '').toLowerCase().trim();

  lines.forEach((line, idx) => {
    const y = titleStartY + idx * lineH;
    const lineW = ctx.measureText(line).width;

    // Highlight matching phrase or first/key line with sweeping yellow marker
    const shouldHighlight = hlLower
      ? line.toLowerCase().includes(hlLower) || idx === 0
      : idx === 0 || idx === 1;

    if (shouldHighlight && highlightSweep > 0.01) {
      ctx.save();
      ctx.fillStyle = accentColor || '#FACC15';
      const barW = Math.min(innerW, lineW + 14) * highlightSweep;
      ctx.fillRect(-cardW / 2 + padX - 6, y + titleSize * 0.1, barW, titleSize * 0.96);
      ctx.restore();
    }

    ctx.fillStyle = '#0F172A';
    ctx.fillText(line, -cardW / 2 + padX, y);
  });

  // Simulated editorial column lines below headline for authentic newspaper look
  const bodyY = titleStartY + lines.length * lineH + cardH * 0.08;
  const maxBodyY = cardH / 2 - padY;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
  for (let row = 0; row < 4; row++) {
    const ry = bodyY + row * Math.max(12, cardH * 0.055);
    if (ry + 6 > maxBodyY) break;
    const widthFactor = row === 3 ? 0.58 : row === 1 ? 0.88 : 1;
    ctx.fillRect(-cardW / 2 + padX, ry, innerW * widthFactor, Math.max(5, cardH * 0.022));
  }

  ctx.restore();
}

/**
 * Template 2: Animated Financial / Trend Line Chart (Up / Down / Volatile)
 */
function drawTrendChart(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const cardW = isPortrait ? w * 0.88 : w * 0.78;
  const cardH = isPortrait ? h * 0.46 : h * 0.62;
  const cardX = (w - cardW) / 2;
  const cardY = h * (isPortrait ? 0.2 : 0.16);
  const enter = easeOutCubic(segElapsed / 0.3);
  const drawProg = easeOutCubic((segElapsed - 0.12) / 0.95);

  const strokeColor =
    mg.chart_direction === 'down'
      ? '#EF4444'
      : mg.chart_direction === 'volatile'
      ? '#F59E0B'
      : '#22C55E';

  const fillRgbaTop =
    mg.chart_direction === 'down'
      ? 'rgba(239, 68, 68, 0.28)'
      : mg.chart_direction === 'volatile'
      ? 'rgba(245, 158, 11, 0.26)'
      : 'rgba(34, 197, 94, 0.28)';

  ctx.save();
  ctx.globalAlpha = enter;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 14);
  ctx.fillStyle = '#11161F';
  ctx.fill();
  ctx.strokeStyle = '#242E3F';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const pad = cardW * 0.07;
  const kickerSize = Math.max(12, Math.round(cardW * 0.025));
  const metricSize = Math.max(28, Math.round(cardW * (isPortrait ? 0.095 : 0.07)));
  const titleSize = Math.max(15, Math.round(cardW * (isPortrait ? 0.036 : 0.028)));

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText((mg.kicker || 'TREND ANALYSIS').toUpperCase(), cardX + pad, cardY + pad);

  ctx.font = `800 ${metricSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = strokeColor;
  const metricVal = mg.metric_value || (mg.chart_direction === 'down' ? '-42%' : '+180%');
  ctx.fillText(metricVal, cardX + pad, cardY + pad + kickerSize + 8);

  ctx.font = `600 ${titleSize}px "DM Sans", sans-serif`;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(
    mg.metric_label || mg.title || 'Pertumbuhan Data',
    cardX + pad,
    cardY + pad + kickerSize + metricSize + 14
  );

  // Chart plotting region
  const plotX = cardX + pad;
  const plotY = cardY + pad + kickerSize + metricSize + titleSize + 32;
  const plotW = cardW - pad * 2;
  const plotH = Math.max(60, cardY + cardH - pad - plotY);

  // Horizontal dashed guide lines
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.setLineDash([5, 6]);
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const gy = plotY + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();
  }
  ctx.restore();

  const normalizedSeries =
    mg.chart_direction === 'down'
      ? [0.16, 0.22, 0.19, 0.38, 0.34, 0.56, 0.52, 0.76, 0.88]
      : mg.chart_direction === 'volatile'
      ? [0.62, 0.32, 0.72, 0.24, 0.65, 0.41, 0.78, 0.22, 0.45]
      : [0.86, 0.8, 0.83, 0.64, 0.68, 0.45, 0.49, 0.24, 0.12];

  const points = normalizedSeries.map((ny, idx) => ({
    x: plotX + (plotW * idx) / (normalizedSeries.length - 1),
    y: plotY + ny * plotH,
  }));

  // Interpolate visible points up to drawProg
  const exactIndex = drawProg * (points.length - 1);
  const fullCount = Math.floor(exactIndex);
  const frac = exactIndex - fullCount;

  const visiblePoints = points.slice(0, fullCount + 1);
  if (fullCount < points.length - 1 && frac > 0) {
    const pA = points[fullCount];
    const pB = points[fullCount + 1];
    visiblePoints.push({
      x: pA.x + (pB.x - pA.x) * frac,
      y: pA.y + (pB.y - pA.y) * frac,
    });
  }

  if (visiblePoints.length >= 2) {
    const lastPt = visiblePoints[visiblePoints.length - 1];

    // Area fill under curve
    const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    areaGrad.addColorStop(0, fillRgbaTop);
    areaGrad.addColorStop(1, 'rgba(17, 22, 31, 0)');
    ctx.beginPath();
    ctx.moveTo(visiblePoints[0].x, plotY + plotH);
    visiblePoints.forEach((pt) => ctx.lineTo(pt.x, pt.y));
    ctx.lineTo(lastPt.x, plotY + plotH);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Main trend line
    ctx.beginPath();
    visiblePoints.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(4, cardW * 0.008);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Glowing leading point
    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, Math.max(9, cardW * 0.016), 0, Math.PI * 2);
    ctx.fillStyle = fillRgbaTop;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, Math.max(4.5, cardW * 0.008), 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Template 3: Big Kinetic Stat / Impact Number Card
 */
function drawBigStat(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const pop = easeOutBack(segElapsed / 0.34);
  const barProg = easeOutCubic((segElapsed - 0.18) / 0.45);
  const fade = easeOutCubic(segElapsed / 0.25);

  const centerY = h * (isPortrait ? 0.43 : 0.46);

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Kicker
  const kickerSize = Math.max(13, Math.round(Math.min(w, h) * 0.024));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    (mg.kicker || 'KEY METRIC').toUpperCase(),
    w / 2,
    centerY - (isPortrait ? h * 0.13 : h * 0.18)
  );

  // Giant impact number
  const numSize = Math.max(54, Math.round(Math.min(w, h) * (isPortrait ? 0.19 : 0.22)));
  ctx.save();
  ctx.translate(w / 2, centerY);
  ctx.scale(0.76 + 0.24 * pop, 0.76 + 0.24 * pop);
  ctx.font = `800 ${numSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillText(mg.metric_value || '80%', 0, 0);
  ctx.restore();

  // Animated accent bar
  const barW = Math.min(w * 0.42, 260) * barProg;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillRect(w / 2 - barW / 2, centerY + numSize * 0.62, barW, 5);

  // Context label
  const labelSize = Math.max(18, Math.round(Math.min(w, h) * 0.038));
  ctx.font = `700 ${labelSize}px "DM Sans", sans-serif`;
  ctx.fillStyle = '#F1F5F9';
  const labelLines = wrapTextLines(
    ctx,
    mg.metric_label || mg.title || 'Fakta Utama Segmen',
    w * 0.78,
    2
  );
  labelLines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, centerY + numSize * 0.62 + 34 + idx * (labelSize * 1.32));
  });

  ctx.restore();
}

/**
 * Template 4: Editorial Split Comparison Card (A vs B)
 */
function drawComparisonCard(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enterLeft = easeOutCubic(segElapsed / 0.34);
  const enterRight = easeOutCubic((segElapsed - 0.14) / 0.36);

  const titleSize = Math.max(18, Math.round(Math.min(w, h) * 0.038));
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(
    mg.title || 'Perbandingan Strategi',
    w / 2,
    h * (isPortrait ? 0.16 : 0.15)
  );

  const leftLabel = mg.compare_left || 'Cara Lama';
  const rightLabel = mg.compare_right || 'Strategi Baru';

  if (isPortrait) {
    const boxW = w * 0.84;
    const boxH = h * 0.2;
    const x = (w - boxW) / 2;
    const topY = h * 0.24;
    const botY = topY + boxH + h * 0.06;

    // Top box (Left / Old)
    ctx.save();
    ctx.globalAlpha = enterLeft;
    ctx.translate((1 - enterLeft) * -28, 0);
    drawRoundedRect(ctx, x, topY, boxW, boxH, 12);
    ctx.fillStyle = '#19141A';
    ctx.fill();
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 ${Math.round(w * 0.032)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#F87171';
    ctx.fillText('SEBELUM / UMUM', w / 2, topY + boxH * 0.3);

    ctx.font = `700 ${Math.round(w * 0.056)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#E2E8F0';
    wrapTextLines(ctx, leftLabel, boxW * 0.84, 2).forEach((ln, idx) => {
      ctx.fillText(ln, w / 2, topY + boxH * 0.6 + idx * (w * 0.068));
    });
    ctx.restore();

    // Bottom box (Right / Winner)
    ctx.save();
    ctx.globalAlpha = enterRight;
    ctx.translate((1 - enterRight) * 28, 0);
    drawRoundedRect(ctx, x, botY, boxW, boxH, 12);
    ctx.fillStyle = '#0D1F18';
    ctx.fill();
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 ${Math.round(w * 0.032)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#4ADE80';
    ctx.fillText('STRATEGI TEPAT', w / 2, botY + boxH * 0.3);

    ctx.font = `800 ${Math.round(w * 0.056)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    wrapTextLines(ctx, rightLabel, boxW * 0.84, 2).forEach((ln, idx) => {
      ctx.fillText(ln, w / 2, botY + boxH * 0.6 + idx * (w * 0.068));
    });
    ctx.restore();

    // Center VS badge
    const vsY = topY + boxH + h * 0.03;
    ctx.beginPath();
    ctx.arc(w / 2, vsY, 24, 0, Math.PI * 2);
    ctx.fillStyle = accentColor || '#FACC15';
    ctx.fill();
    ctx.font = `800 16px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#0B0E14';
    ctx.fillText('VS', w / 2, vsY + 1);
  } else {
    const gap = w * 0.04;
    const boxW = w * 0.38;
    const boxH = h * 0.5;
    const y = h * 0.25;
    const leftX = w / 2 - gap / 2 - boxW;
    const rightX = w / 2 + gap / 2;

    // Left box
    ctx.save();
    ctx.globalAlpha = enterLeft;
    ctx.translate(0, (1 - enterLeft) * 24);
    drawRoundedRect(ctx, leftX, y, boxW, boxH, 12);
    ctx.fillStyle = '#19141A';
    ctx.fill();
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 ${Math.round(h * 0.025)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#F87171';
    ctx.fillText('SEBELUM / UMUM', leftX + boxW / 2, y + boxH * 0.26);

    ctx.font = `700 ${Math.round(h * 0.048)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#E2E8F0';
    wrapTextLines(ctx, leftLabel, boxW * 0.82, 3).forEach((ln, idx) => {
      ctx.fillText(ln, leftX + boxW / 2, y + boxH * 0.52 + idx * (h * 0.062));
    });
    ctx.restore();

    // Right box
    ctx.save();
    ctx.globalAlpha = enterRight;
    ctx.translate(0, (1 - enterRight) * 24);
    drawRoundedRect(ctx, rightX, y, boxW, boxH, 12);
    ctx.fillStyle = '#0D1F18';
    ctx.fill();
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 ${Math.round(h * 0.025)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#4ADE80';
    ctx.fillText('STRATEGI TEPAT', rightX + boxW / 2, y + boxH * 0.26);

    ctx.font = `800 ${Math.round(h * 0.048)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    wrapTextLines(ctx, rightLabel, boxW * 0.82, 3).forEach((ln, idx) => {
      ctx.fillText(ln, rightX + boxW / 2, y + boxH * 0.52 + idx * (h * 0.062));
    });
    ctx.restore();

    // Center VS badge
    ctx.beginPath();
    ctx.arc(w / 2, y + boxH / 2, Math.max(24, h * 0.042), 0, Math.PI * 2);
    ctx.fillStyle = accentColor || '#FACC15';
    ctx.fill();
    ctx.font = `800 ${Math.max(15, Math.round(h * 0.028))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#0B0E14';
    ctx.fillText('VS', w / 2, y + boxH / 2 + 1);
  }

  ctx.restore();
}

export function hasActiveMotionGraphic(seg: EditSegment | null | undefined): boolean {
  if (!seg || !seg.b_roll.needed) return false;
  const tpl = seg.b_roll.motion_graphic?.template;
  return Boolean(tpl && tpl !== 'none');
}

/**
 * Shared 60fps Canvas renderer for Raymond Chin-style animated B-Roll motion graphics.
 * Used identically by both PreviewMonitor (live preview) and videoRenderer (1080p export).
 */
export function drawMotionGraphicBRoll(
  ctx: CanvasRenderingContext2D,
  seg: EditSegment,
  segElapsed: number,
  width: number,
  height: number,
  accentColor = '#FACC15'
): void {
  const mg = seg.b_roll.motion_graphic;
  if (!mg || mg.template === 'none') return;

  switch (mg.template) {
    case 'headline_highlight':
      drawHeadlineHighlight(ctx, mg, segElapsed, width, height, accentColor);
      break;
    case 'trend_chart':
      drawTrendChart(ctx, mg, segElapsed, width, height);
      break;
    case 'big_stat':
      drawBigStat(ctx, mg, segElapsed, width, height, accentColor);
      break;
    case 'comparison_card':
      drawComparisonCard(ctx, mg, segElapsed, width, height, accentColor);
      break;
  }
}
