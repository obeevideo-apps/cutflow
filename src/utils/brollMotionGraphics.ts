import type { BRollMotionGraphic, EditSegment, StyleProfile } from '../types/editor';

interface ResolvedBRollTheme {
  highlightColor: string;
  primaryColor: string;
  sansFont: string;
  headingFont: string;
  isGlass: boolean;
  isSaas: boolean;
  isEditorial: boolean;
}

function resolveBRollTheme(accentColor: string, styleProfile?: StyleProfile): ResolvedBRollTheme {
  const highlightColor = accentColor || styleProfile?.highlight_color || '#FACC15';
  const primaryColor = styleProfile?.primary_color || '#FFFFFF';
  const fontHint = (styleProfile?.font_style || '').toLowerCase();
  const cardStyle = styleProfile?.card_style;

  const isSerif =
    cardStyle === 'editorial_paper' ||
    (fontHint.includes('serif') && !fontHint.includes('sans-serif'));
  const isCleanSans =
    cardStyle === 'glass_clean' || fontHint.includes('inter') || fontHint.includes('apple');

  const sansFont = isCleanSans
    ? '"Inter", "Plus Jakarta Sans", sans-serif'
    : '"Plus Jakarta Sans", "Inter", sans-serif';
  const headingFont = isSerif
    ? '"Playfair Display", "Merriweather", Georgia, serif'
    : sansFont;

  return {
    highlightColor,
    primaryColor,
    sansFont,
    headingFont,
    isGlass: cardStyle === 'glass_clean',
    isSaas: cardStyle === 'saas_dashboard',
    isEditorial: cardStyle === 'editorial_paper',
  };
}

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

let activeOverlayBackdrop = false;

function drawEditorialGridBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  segElapsed: number
) {
  if (activeOverlayBackdrop) {
    ctx.save();
    drawRoundedRect(ctx, 0, 0, w, h, 14);
    ctx.clip();

    const ovGrad = ctx.createLinearGradient(0, 0, w, h);
    ovGrad.addColorStop(0, '#0C111B');
    ovGrad.addColorStop(1, '#070A10');
    ctx.fillStyle = ovGrad;
    ctx.fillRect(0, 0, w, h);

    const gridStep = Math.max(18, Math.round(Math.min(w, h) * 0.085));
    const drift = (segElapsed * 12) % gridStep;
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
    return;
  }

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

/**
 * Template 5: Trending Viral Social Post / Notification Card (X / Threads / Glass Card)
 */
function drawSocialProofCard(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.34);
  const sweep = easeOutCubic((segElapsed - 0.2) / 0.55);
  const floatY = Math.sin(segElapsed * 2.1) * 4;

  const cardW = isPortrait ? w * 0.88 : w * 0.7;
  const cardH = isPortrait ? h * 0.38 : h * 0.56;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.46) + floatY);
  ctx.scale(0.84 + 0.16 * enter, 0.84 + 0.16 * enter);

  // Subtle colored halo behind floating card
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 20;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = '#131A26';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const pad = cardW * 0.075;
  const avatarR = Math.max(18, Math.round(cardW * 0.052));
  const headY = cardY + pad + avatarR;
  const avatarX = cardX + pad + avatarR;

  // Avatar gradient circle
  const avGrad = ctx.createLinearGradient(
    avatarX - avatarR,
    headY - avatarR,
    avatarX + avatarR,
    headY + avatarR
  );
  avGrad.addColorStop(0, accentColor || '#FACC15');
  avGrad.addColorStop(1, '#EA580C');
  ctx.beginPath();
  ctx.arc(avatarX, headY, avatarR, 0, Math.PI * 2);
  ctx.fillStyle = avGrad;
  ctx.fill();

  ctx.font = `800 ${Math.round(avatarR * 0.9)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rawHandle = (mg.kicker || '@insider').trim();
  const initial = rawHandle.replace(/^@/, '').charAt(0).toUpperCase() || 'C';
  ctx.fillText(initial, avatarX, headY + 1);

  // Handle + Verified Check Badge
  const handleSize = Math.max(13, Math.round(cardW * 0.032));
  const textStartX = avatarX + avatarR + pad * 0.55;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${handleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#F8FAFC';
  const handleLabel = rawHandle.slice(0, 28);
  ctx.fillText(handleLabel, textStartX, headY - handleSize * 0.45);

  const handleW = ctx.measureText(handleLabel).width;
  const badgeX = textStartX + handleW + 14;
  const badgeY = headY - handleSize * 0.45;
  ctx.beginPath();
  ctx.arc(badgeX, badgeY, Math.max(7, handleSize * 0.44), 0, Math.PI * 2);
  ctx.fillStyle = '#38BDF8';
  ctx.fill();
  ctx.strokeStyle = '#0B0E14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(badgeX - 3.5, badgeY);
  ctx.lineTo(badgeX - 1, badgeY + 2.8);
  ctx.lineTo(badgeX + 4, badgeY - 2.8);
  ctx.stroke();

  ctx.font = `500 ${Math.max(11, Math.round(handleSize * 0.78))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('TRENDING POST · BARU SAJA', textStartX, headY + handleSize * 0.65);

  // Post body text with highlight sweep
  const bodySize = Math.max(17, Math.round(cardW * (isPortrait ? 0.056 : 0.044)));
  ctx.font = `700 ${bodySize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = 'top';
  const bodyLines = wrapTextLines(
    ctx,
    mg.title || 'Visual dinamis setiap 3 detik meningkatkan retensi penonton secara drastis.',
    cardW - pad * 2,
    3
  );
  const lineH = bodySize * 1.36;
  const bodyTop = headY + avatarR + cardH * 0.08;
  const hlLower = (mg.highlight_text || '').toLowerCase().trim();

  bodyLines.forEach((line, idx) => {
    const ly = bodyTop + idx * lineH;
    const lw = ctx.measureText(line).width;
    const match = hlLower ? line.toLowerCase().includes(hlLower) || idx === bodyLines.length - 1 : idx === 0;
    if (match && sweep > 0.01) {
      ctx.save();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
      drawRoundedRect(
        ctx,
        cardX + pad - 6,
        ly - 2,
        Math.min(cardW - pad * 2 + 12, lw + 12) * sweep,
        bodySize * 1.15,
        5
      );
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = match ? accentColor || '#FACC15' : '#F1F5F9';
    ctx.fillText(line, cardX + pad, ly);
  });

  // Footer engagement strip
  const footY = cardY + cardH - pad - Math.max(18, cardH * 0.08);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cardX + pad, footY - 14);
  ctx.lineTo(cardX + cardW - pad, footY - 14);
  ctx.stroke();

  const metricSize = Math.max(13, Math.round(cardW * 0.036));
  ctx.font = `800 ${metricSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#22C55E';
  const metricVal = mg.metric_value || '24.8K';
  ctx.fillText(`▲ ${metricVal}`, cardX + pad, footY);

  const mvW = ctx.measureText(`▲ ${metricVal}`).width;
  ctx.font = `500 ${Math.max(12, Math.round(cardW * 0.029))}px "DM Sans", sans-serif`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(mg.metric_label || 'Disimpan · Viral', cardX + pad + mvW + 14, footY + 1);

  ctx.restore();
}

/**
 * Template 6: Trending Progressive 3-Step Checklist (Ali Abdaal / Productivity Reels)
 */
function drawChecklistSteps(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const cardW = isPortrait ? w * 0.88 : w * 0.72;
  const startX = (w - cardW) / 2;
  const topY = h * (isPortrait ? 0.16 : 0.14);

  const headFade = easeOutCubic(segElapsed / 0.25);
  ctx.save();
  ctx.globalAlpha = headFade;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const kickerSize = Math.max(12, Math.round(cardW * 0.028));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillText((mg.kicker || 'CHECKLIST UTAMA').toUpperCase(), startX, topY);

  const titleSize = Math.max(20, Math.round(cardW * (isPortrait ? 0.065 : 0.05)));
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(mg.title || 'Langkah Eksekusi Cepat', startX, topY + kickerSize + 8);
  ctx.restore();

  const steps = [
    mg.compare_left || 'Tarik perhatian di 2 detik awal',
    mg.highlight_text || 'Gunakan B-Roll tiap 3 detik',
    mg.compare_right || 'Tambahkan SFX transisi presisi',
  ];

  const listTop = topY + kickerSize + titleSize + (isPortrait ? 34 : 28);
  const rowH = isPortrait ? h * 0.095 : h * 0.145;
  const rowGap = isPortrait ? h * 0.022 : h * 0.032;

  steps.forEach((stepText, idx) => {
    const delay = 0.08 + idx * 0.22;
    const prog = easeOutBack((segElapsed - delay) / 0.34);
    const alpha = easeOutCubic((segElapsed - delay) / 0.22);
    const checkProg = easeOutCubic((segElapsed - delay - 0.14) / 0.22);

    const ry = listTop + idx * (rowH + rowGap);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate((1 - Math.min(1, prog)) * -28, 0);

    drawRoundedRect(ctx, startX, ry, cardW, rowH, 12);
    ctx.fillStyle = idx === 1 ? '#182232' : '#11161F';
    ctx.fill();
    ctx.strokeStyle = idx === 1 ? accentColor || '#FACC15' : '#242E3F';
    ctx.lineWidth = idx === 1 ? 2 : 1.25;
    ctx.stroke();

    // Animated green checkmark badge
    const badgeR = Math.max(15, rowH * 0.28);
    const bx = startX + Math.max(22, cardW * 0.06) + badgeR;
    const by = ry + rowH / 2;

    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = checkProg > 0.2 ? 'rgba(34, 197, 94, 0.2)' : '#1D2534';
    ctx.fill();
    ctx.strokeStyle = checkProg > 0.2 ? '#22C55E' : '#475569';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (checkProg > 0.05) {
      ctx.strokeStyle = '#4ADE80';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const s = badgeR * 0.48;
      ctx.moveTo(bx - s * 0.75, by + s * 0.05);
      ctx.lineTo(bx - s * 0.1, by + s * 0.65 * Math.min(1, checkProg * 2));
      if (checkProg > 0.45) {
        const p2 = (checkProg - 0.45) / 0.55;
        ctx.lineTo(
          bx - s * 0.1 + s * 0.95 * p2,
          by + s * 0.65 - s * 1.2 * p2
        );
      }
      ctx.stroke();
    }

    const stepFontSize = Math.max(14, Math.round(cardW * (isPortrait ? 0.044 : 0.032)));
    ctx.font = `700 ${stepFontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textX = bx + badgeR + Math.max(14, cardW * 0.035);
    const lines = wrapTextLines(ctx, stepText, cardW - (textX - startX) - 18, 2);
    if (lines.length === 1) {
      ctx.fillText(lines[0], textX, by);
    } else {
      const lh = stepFontSize * 1.2;
      lines.forEach((ln, li) => {
        ctx.fillText(ln, textX, by - lh / 2 + li * lh);
      });
    }

    ctx.restore();
  });
}

/**
 * Template 7: Trending High-Contrast Kinetic Typography Quote (Iman Gadzhi / Doc Style)
 */
function drawKineticQuote(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const centerY = h * (isPortrait ? 0.43 : 0.47);
  const spotlight = ctx.createRadialGradient(w / 2, centerY, 20, w / 2, centerY, Math.max(w, h) * 0.52);
  spotlight.addColorStop(0, 'rgba(234, 88, 12, 0.16)');
  spotlight.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spotlight;
  ctx.fillRect(0, 0, w, h);

  const enter = easeOutCubic(segElapsed / 0.35);
  const accentSweep = easeOutCubic((segElapsed - 0.18) / 0.5);

  ctx.save();
  ctx.globalAlpha = enter;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Kicker tag
  const kickerSize = Math.max(12, Math.round(Math.min(w, h) * 0.024));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillText(
    `“ ${(mg.kicker || 'INSIGHT UTAMA').toUpperCase()} ”`,
    w / 2,
    centerY - (isPortrait ? h * 0.17 : h * 0.24)
  );

  // Kinetic bold quote lines
  const quoteSize = Math.max(24, Math.round(w * (isPortrait ? 0.072 : 0.048)));
  ctx.font = `800 ${quoteSize}px "Plus Jakarta Sans", sans-serif`;
  const quoteText = mg.title || 'Perhatian penonton adalah mata uang paling berharga saat ini.';
  const lines = wrapTextLines(ctx, quoteText, w * 0.82, 4);
  const lineH = quoteSize * 1.32;
  const blockTop = centerY - ((lines.length - 1) * lineH) / 2;
  const hlLower = (mg.highlight_text || '').toLowerCase().trim();

  lines.forEach((line, idx) => {
    const ly = blockTop + idx * lineH;
    const lw = ctx.measureText(line).width;
    const lineReveal = easeOutCubic((segElapsed - idx * 0.12) / 0.32);
    const isHighlightLine = hlLower
      ? line.toLowerCase().includes(hlLower)
      : idx === Math.floor(lines.length / 2);

    ctx.save();
    ctx.globalAlpha = lineReveal;
    ctx.translate(0, (1 - lineReveal) * 18);

    if (isHighlightLine && accentSweep > 0.02) {
      const boxW = (lw + 28) * accentSweep;
      drawRoundedRect(ctx, w / 2 - boxW / 2, ly - quoteSize * 0.62, boxW, quoteSize * 1.24, 8);
      ctx.fillStyle = accentColor || '#FACC15';
      ctx.fill();
      ctx.fillStyle = '#0B0E14';
    } else {
      ctx.fillStyle = '#F8FAFC';
    }
    ctx.fillText(line, w / 2, ly);
    ctx.restore();
  });

  // Clean bottom editorial divider
  const ruleW = Math.min(w * 0.3, 180) * accentSweep;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(w / 2 - ruleW / 2, blockTop + lines.length * lineH + 14, ruleW, 3);

  ctx.restore();
}

/**
 * Template 8: Trending 3-Phase Roadmap / Execution Timeline
 */
function drawRoadmapTimeline(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const padX = w * 0.08;
  const innerW = w - padX * 2;
  const headY = h * (isPortrait ? 0.16 : 0.15);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const kickerSize = Math.max(12, Math.round(Math.min(w, h) * 0.023));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillText((mg.kicker || 'ALUR PROSES').toUpperCase(), w / 2, headY);

  const titleSize = Math.max(20, Math.round(Math.min(w, h) * 0.044));
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(mg.title || '3 Tahap Eksekusi', w / 2, headY + kickerSize + 8);
  ctx.restore();

  const stages = [
    { num: '01', text: mg.compare_left || 'Riset & Hook' },
    { num: '02', text: mg.highlight_text || 'Produksi Cepat' },
    { num: '03', text: mg.compare_right || 'Distribusi Masif' },
  ];

  const lineProg = easeOutCubic((segElapsed - 0.08) / 0.85);

  if (isPortrait) {
    const spineX = w * 0.18;
    const startY = h * 0.3;
    const stepY = h * 0.165;
    const endY = startY + stepY * 2;

    // Spine track + animated fill
    ctx.strokeStyle = '#242E3F';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(spineX, startY);
    ctx.lineTo(spineX, endY);
    ctx.stroke();

    ctx.strokeStyle = accentColor || '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(spineX, startY);
    ctx.lineTo(spineX, startY + (endY - startY) * lineProg);
    ctx.stroke();

    stages.forEach((st, idx) => {
      const cy = startY + idx * stepY;
      const nodeProg = easeOutBack((segElapsed - idx * 0.22) / 0.34);

      ctx.save();
      ctx.globalAlpha = easeOutCubic((segElapsed - idx * 0.22) / 0.25);

      ctx.beginPath();
      ctx.arc(spineX, cy, 22 * Math.min(1.06, nodeProg), 0, Math.PI * 2);
      ctx.fillStyle = idx === 1 ? accentColor || '#FACC15' : '#161C27';
      ctx.fill();
      ctx.strokeStyle = accentColor || '#FACC15';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.font = `800 14px "JetBrains Mono", monospace`;
      ctx.fillStyle = idx === 1 ? '#0B0E14' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.num, spineX, cy + 1);

      const cardX = spineX + 38;
      const cardW = w - cardX - padX;
      const cardH = stepY * 0.68;
      drawRoundedRect(ctx, cardX, cy - cardH / 2, cardW, cardH, 12);
      ctx.fillStyle = '#11161F';
      ctx.fill();
      ctx.strokeStyle = idx === 1 ? accentColor || '#FACC15' : '#242E3F';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const stFont = Math.max(15, Math.round(w * 0.042));
      ctx.font = `700 ${stFont}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'left';
      wrapTextLines(ctx, st.text, cardW - 28, 2).forEach((ln, li, arr) => {
        const offset = (li - (arr.length - 1) / 2) * (stFont * 1.24);
        ctx.fillText(ln, cardX + 16, cy + offset);
      });

      ctx.restore();
    });
  } else {
    const cy = h * 0.48;
    const nodeW = innerW * 0.27;
    const centers = [padX + nodeW / 2, w / 2, w - padX - nodeW / 2];

    // Horizontal progress track
    ctx.strokeStyle = '#242E3F';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(centers[0], cy - 52);
    ctx.lineTo(centers[2], cy - 52);
    ctx.stroke();

    ctx.strokeStyle = accentColor || '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(centers[0], cy - 52);
    ctx.lineTo(centers[0] + (centers[2] - centers[0]) * lineProg, cy - 52);
    ctx.stroke();

    stages.forEach((st, idx) => {
      const cx = centers[idx];
      const nodeProg = easeOutBack((segElapsed - idx * 0.22) / 0.34);

      ctx.save();
      ctx.globalAlpha = easeOutCubic((segElapsed - idx * 0.22) / 0.25);

      ctx.beginPath();
      ctx.arc(cx, cy - 52, 24 * Math.min(1.06, nodeProg), 0, Math.PI * 2);
      ctx.fillStyle = idx === 1 ? accentColor || '#FACC15' : '#161C27';
      ctx.fill();
      ctx.strokeStyle = accentColor || '#FACC15';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.font = `800 15px "JetBrains Mono", monospace`;
      ctx.fillStyle = idx === 1 ? '#0B0E14' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.num, cx, cy - 51);

      const boxH = h * 0.24;
      drawRoundedRect(ctx, cx - nodeW / 2, cy - 6, nodeW, boxH, 12);
      ctx.fillStyle = '#11161F';
      ctx.fill();
      ctx.strokeStyle = idx === 1 ? accentColor || '#FACC15' : '#242E3F';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const stFont = Math.max(15, Math.round(h * 0.036));
      ctx.font = `700 ${stFont}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#F8FAFC';
      wrapTextLines(ctx, st.text, nodeW - 24, 2).forEach((ln, li, arr) => {
        const offset = (li - (arr.length - 1) / 2) * (stFont * 1.24);
        ctx.fillText(ln, cx, cy - 6 + boxH / 2 + offset);
      });

      ctx.restore();
    });
  }
}

/**
 * Template 9: Trending Floating SaaS / Analytics Dashboard UI Mockup
 */
function drawDashboardMockup(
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
  const barsProg = easeOutCubic((segElapsed - 0.14) / 0.72);

  const winW = isPortrait ? w * 0.88 : w * 0.76;
  const winH = isPortrait ? h * 0.45 : h * 0.62;
  const winX = -winW / 2;
  const winY = -winH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  drawRoundedRect(ctx, winX, winY, winW, winH, 16);
  ctx.fillStyle = '#11161F';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#2A3548';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Browser window top bar
  const barH = Math.max(32, winH * 0.12);
  ctx.fillStyle = '#161C27';
  drawRoundedRect(ctx, winX, winY, winW, barH, 14);
  ctx.fill();
  ctx.fillRect(winX, winY + barH - 10, winW, 10);

  const dotR = Math.max(4, barH * 0.15);
  const dotColors = ['#EF4444', '#F59E0B', '#22C55E'];
  dotColors.forEach((col, i) => {
    ctx.beginPath();
    ctx.arc(winX + 20 + i * (dotR * 3), winY + barH / 2, dotR, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  });

  // URL pill
  const urlFont = Math.max(10, Math.round(barH * 0.34));
  ctx.font = `500 ${urlFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((mg.kicker || 'analytics.cutflow.studio').toLowerCase(), 0, winY + barH / 2 + 1);

  // Dashboard title + Live Metric KPI
  const pad = winW * 0.065;
  const contentTop = winY + barH + pad * 0.8;
  const titleSize = Math.max(14, Math.round(winW * 0.032));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${titleSize}px "DM Sans", sans-serif`;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(mg.title || 'Performa Analitik Real-Time', winX + pad, contentTop);

  const barAccent =
    mg.chart_direction === 'down'
      ? '#EF4444'
      : mg.chart_direction === 'volatile'
      ? '#F59E0B'
      : accentColor || '#22C55E';

  const kpiSize = Math.max(26, Math.round(winW * (isPortrait ? 0.095 : 0.068)));
  ctx.font = `800 ${kpiSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = barAccent;
  ctx.fillText(mg.metric_value || '+240%', winX + pad, contentTop + titleSize + 6);

  const kpiW = ctx.measureText(mg.metric_value || '+240%').width;
  const subSize = Math.max(12, Math.round(winW * 0.028));
  ctx.font = `500 ${subSize}px "DM Sans", sans-serif`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    mg.metric_label || 'Pertumbuhan performa',
    winX + pad + kpiW + 14,
    contentTop + titleSize + kpiSize * 0.48
  );

  // Animated 7-bar chart area
  const chartX = winX + pad;
  const chartY = contentTop + titleSize + kpiSize + 24;
  const chartW = winW - pad * 2;
  const chartH = Math.max(60, winY + winH - pad - chartY);

  const heights =
    mg.chart_direction === 'down'
      ? [0.92, 0.84, 0.72, 0.64, 0.48, 0.34, 0.22]
      : mg.chart_direction === 'volatile'
      ? [0.42, 0.85, 0.38, 0.92, 0.52, 0.78, 0.62]
      : [0.24, 0.36, 0.45, 0.58, 0.7, 0.84, 0.98];

  const barCount = heights.length;
  const gap = chartW * 0.04;
  const colW = (chartW - gap * (barCount - 1)) / barCount;

  heights.forEach((hNorm, idx) => {
    const colProg = Math.min(1, Math.max(0, barsProg * 1.25 - idx * 0.08));
    const curH = Math.max(6, chartH * hNorm * easeOutCubic(colProg));
    const bx = chartX + idx * (colW + gap);
    const by = chartY + chartH - curH;

    drawRoundedRect(ctx, bx, by, colW, curH, 6);
    ctx.fillStyle = idx === barCount - 1 ? barAccent : 'rgba(148, 163, 184, 0.28)';
    ctx.fill();
  });

  ctx.restore();
}

/**
 * Template 10: Trending Chat / DM Bubble Pop-Up (WA / iMessage / DM Storytelling)
 */
function drawChatPopup(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const cardW = isPortrait ? w * 0.88 : w * 0.72;
  const cardH = isPortrait ? h * 0.48 : h * 0.66;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;
  const enter = easeOutBack(segElapsed / 0.3);

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);

  // Phone / Chat container
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = '#0F1520';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#253042';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Chat Header
  const headerH = Math.max(38, cardH * 0.15);
  drawRoundedRect(ctx, cardX, cardY, cardW, headerH, 16);
  ctx.fillStyle = '#161E2C';
  ctx.fill();
  ctx.fillRect(cardX, cardY + headerH - 12, cardW, 12);

  const avR = Math.max(12, headerH * 0.3);
  const avX = cardX + 18 + avR;
  const avY = cardY + headerH / 2;
  ctx.beginPath();
  ctx.arc(avX, avY, avR, 0, Math.PI * 2);
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fill();

  const senderName = (mg.kicker || 'Klien / Partner').trim();
  ctx.font = `800 ${Math.round(avR * 0.95)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(senderName.charAt(0).toUpperCase() || 'K', avX, avY + 1);

  const nameFont = Math.max(12, Math.round(cardW * 0.032));
  ctx.textAlign = 'left';
  ctx.font = `700 ${nameFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(senderName.slice(0, 26), avX + avR + 10, avY - nameFont * 0.36);

  ctx.font = `600 ${Math.max(10, Math.round(nameFont * 0.72))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#4ADE80';
  const statusLabel = segElapsed > 0.35 && segElapsed < 0.95 ? 'sedang mengetik...' : 'aktif sekarang';
  ctx.fillText(statusLabel, avX + avR + 10, avY + nameFont * 0.52);

  // Chat Bubbles
  const padX = cardW * 0.06;
  const maxBubbleW = cardW * 0.74;
  const fontSize = Math.max(12, Math.round(cardW * (isPortrait ? 0.038 : 0.03)));
  const lineH = fontSize * 1.32;
  let cursorY = cardY + headerH + Math.max(14, cardH * 0.06);

  const msg1 = mg.compare_left || 'Gimana caranya biar penonton nggak langsung skip?';
  const msg2 = mg.highlight_text || 'Ganti B-Roll tiap 3 detik & pakai hook visual!';
  const msg3 = mg.compare_right || '';

  const messages: Array<{ text: string; isSelf: boolean; delay: number; time: string }> = [
    { text: msg1, isSelf: false, delay: 0.08, time: '10:02' },
    { text: msg2, isSelf: true, delay: 0.48, time: '10:03' },
  ];
  if (msg3.trim()) {
    messages.push({ text: msg3, isSelf: false, delay: 0.95, time: '10:03' });
  }

  messages.forEach((m) => {
    const p = easeOutBack((segElapsed - m.delay) / 0.34);
    const alpha = easeOutCubic((segElapsed - m.delay) / 0.22);
    if (alpha <= 0.01) return;

    ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    const lines = wrapTextLines(ctx, m.text, maxBubbleW - 24, 3);
    const longest = Math.max(80, ...lines.map((l) => ctx.measureText(l).width));
    const bubbleW = Math.min(maxBubbleW, longest + 28);
    const bubbleH = lines.length * lineH + 22;
    const bx = m.isSelf ? cardX + cardW - padX - bubbleW : cardX + padX;

    if (cursorY + bubbleH > cardY + cardH - 10) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(0, (1 - Math.min(1.05, p)) * 18);

    drawRoundedRect(ctx, bx, cursorY, bubbleW, bubbleH, 12);
    ctx.fillStyle = m.isSelf ? accentColor || '#FACC15' : '#1E293B';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = m.isSelf ? '#0B0E14' : '#F8FAFC';
    lines.forEach((ln, li) => {
      ctx.fillText(ln, bx + 12, cursorY + 9 + li * lineH);
    });

    ctx.font = `500 ${Math.max(9, Math.round(fontSize * 0.65))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = m.isSelf ? 'rgba(11, 14, 20, 0.72)' : '#94A3B8';
    ctx.textAlign = 'right';
    ctx.fillText(m.isSelf ? `${m.time} ✓✓` : m.time, bx + bubbleW - 10, cursorY + bubbleH - 13);

    ctx.restore();
    cursorY += bubbleH + Math.max(10, cardH * 0.035);
  });

  ctx.restore();
}

/**
 * Template 11: Trending Search Bar Typing + Featured Result Snippet
 */
function drawSearchBar(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const cardW = isPortrait ? w * 0.88 : w * 0.76;
  const startX = (w - cardW) / 2;
  const enter = easeOutCubic(segElapsed / 0.25);

  const barH = Math.max(46, Math.round(cardW * (isPortrait ? 0.13 : 0.095)));
  const barY = h * (isPortrait ? 0.23 : 0.22);

  ctx.save();
  ctx.globalAlpha = enter;

  // Top browser/engine label
  const domainSize = Math.max(11, Math.round(cardW * 0.025));
  ctx.font = `600 ${domainSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText((mg.kicker || 'google.com/search').toLowerCase(), startX + 4, barY - 10);

  // Search Pill Bar
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  drawRoundedRect(ctx, startX, barY, cardW, barH, 14);
  ctx.fillStyle = '#141B26';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = accentColor || '#FACC15';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Magnifying Glass Icon
  const iconR = Math.max(7, barH * 0.18);
  const iconCx = startX + 20 + iconR;
  const iconCy = barY + barH / 2 - 1;
  ctx.strokeStyle = accentColor || '#FACC15';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(iconCx, iconCy, iconR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(iconCx + iconR * 0.7, iconCy + iconR * 0.7);
  ctx.lineTo(iconCx + iconR * 1.45, iconCy + iconR * 1.45);
  ctx.stroke();

  // Typewriter query text
  const fullQuery = (mg.title || 'kenapa konten video cepat dilupakan?').trim();
  const typeProg = Math.min(1, Math.max(0, (segElapsed - 0.06) / 0.85));
  const visibleChars = Math.max(1, Math.floor(fullQuery.length * typeProg));
  const typedText = fullQuery.slice(0, visibleChars);
  const showCaret = Math.floor(segElapsed * 3.5) % 2 === 0 || typeProg < 1;

  const queryFont = Math.max(13, Math.round(cardW * (isPortrait ? 0.042 : 0.032)));
  ctx.font = `700 ${queryFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const textX = iconCx + iconR + 16;
  const maxQueryW = cardW - (textX - startX) - 24;
  let displayStr = typedText;
  while (displayStr.length > 4 && ctx.measureText(displayStr).width > maxQueryW) {
    displayStr = displayStr.slice(1);
  }
  ctx.fillText(displayStr, textX, barY + barH / 2);

  if (showCaret) {
    const caretX = textX + ctx.measureText(displayStr).width + 3;
    ctx.fillStyle = accentColor || '#FACC15';
    ctx.fillRect(caretX, barY + barH * 0.28, 2.5, barH * 0.44);
  }

  // Featured Answer Card sliding up below search bar
  const resultProg = easeOutBack((segElapsed - 0.55) / 0.38);
  const resultAlpha = easeOutCubic((segElapsed - 0.55) / 0.24);
  if (resultAlpha > 0.01) {
    const resY = barY + barH + 18;
    const resH = isPortrait ? h * 0.25 : h * 0.36;

    ctx.save();
    ctx.globalAlpha = resultAlpha;
    ctx.translate(0, (1 - Math.min(1.04, resultProg)) * 20);

    drawRoundedRect(ctx, startX, resY, cardW, resH, 14);
    ctx.fillStyle = '#11161F';
    ctx.fill();
    ctx.strokeStyle = '#242E3F';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const pad = cardW * 0.06;
    const badgeFont = Math.max(11, Math.round(cardW * 0.025));
    ctx.font = `700 ${badgeFont}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#38BDF8';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `HASIL TERATAS · ${(mg.metric_value || '1.4M hasil').toUpperCase()}`,
      startX + pad,
      resY + pad
    );

    const hlSweep = easeOutCubic((segElapsed - 0.72) / 0.5);
    const ansFont = Math.max(16, Math.round(cardW * (isPortrait ? 0.052 : 0.04)));
    ctx.font = `800 ${ansFont}px "Plus Jakarta Sans", sans-serif`;
    const ansLines = wrapTextLines(
      ctx,
      mg.highlight_text || 'Visual statis membuat 70% penonton berhenti menonton.',
      cardW - pad * 2,
      2
    );
    const ansTop = resY + pad + badgeFont + 10;
    ansLines.forEach((ln, idx) => {
      const ly = ansTop + idx * (ansFont * 1.32);
      const lw = ctx.measureText(ln).width;
      if (idx === 0 && hlSweep > 0.02) {
        ctx.fillStyle = accentColor || '#FACC15';
        ctx.fillRect(startX + pad - 4, ly + ansFont * 0.08, (lw + 8) * hlSweep, ansFont * 0.95);
        ctx.fillStyle = '#0B0E14';
      } else {
        ctx.fillStyle = '#F8FAFC';
      }
      ctx.fillText(ln, startX + pad, ly);
    });

    const subFont = Math.max(12, Math.round(cardW * (isPortrait ? 0.032 : 0.026)));
    ctx.font = `500 ${subFont}px "DM Sans", sans-serif`;
    ctx.fillStyle = '#94A3B8';
    const subLines = wrapTextLines(
      ctx,
      mg.metric_label || 'Sisipkan perubahan visual dan motion graphic agar retensi tetap tinggi.',
      cardW - pad * 2,
      2
    );
    const subTop = ansTop + ansLines.length * (ansFont * 1.32) + 10;
    subLines.forEach((ln, idx) => {
      ctx.fillText(ln, startX + pad, subTop + idx * (subFont * 1.35));
    });

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Template 12: Trending Documentary Polaroid Photo Collage + Evidence Stamp
 */
function drawPhotoCollage(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  accentColor: string
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const headY = h * (isPortrait ? 0.14 : 0.12);
  const fade = easeOutCubic(segElapsed / 0.25);

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const kickerSize = Math.max(11, Math.round(Math.min(w, h) * 0.022));
  ctx.font = `700 ${kickerSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = accentColor || '#FACC15';
  ctx.fillText((mg.kicker || 'ARSIP DOKUMENTER').toUpperCase(), w / 2, headY);

  const titleSize = Math.max(18, Math.round(Math.min(w, h) * 0.042));
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(mg.title || 'Kronologi & Bukti Lapangan', w / 2, headY + kickerSize + 6);
  ctx.restore();

  const frames = [
    {
      label: mg.compare_left || 'Tahap Awal',
      delay: 0.06,
      rot: -0.09,
      cx: isPortrait ? w * 0.34 : w * 0.27,
      cy: isPortrait ? h * 0.36 : h * 0.48,
      motif: 'bars' as const,
      tint: '#1E293B',
      accent: '#38BDF8',
    },
    {
      label: mg.compare_right || 'Dampak Akhir',
      delay: 0.2,
      rot: 0.08,
      cx: isPortrait ? w * 0.67 : w * 0.73,
      cy: isPortrait ? h * 0.42 : h * 0.5,
      motif: 'wave' as const,
      tint: '#172521',
      accent: '#4ADE80',
    },
    {
      label: mg.highlight_text || 'Temuan Utama',
      delay: 0.34,
      rot: -0.025,
      cx: w * 0.5,
      cy: isPortrait ? h * 0.56 : h * 0.55,
      motif: 'focus' as const,
      tint: '#1E1B2E',
      accent: accentColor || '#FACC15',
    },
  ];

  const cardW = isPortrait ? w * 0.44 : w * 0.29;
  const cardH = cardW * 1.15;

  frames.forEach((fr, idx) => {
    const enter = easeOutBack((segElapsed - fr.delay) / 0.38);
    const alpha = easeOutCubic((segElapsed - fr.delay) / 0.24);
    if (alpha <= 0.01) return;

    const drift = Math.sin(segElapsed * 1.6 + idx * 1.4) * 2.5;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fr.cx, fr.cy + drift);
    ctx.rotate(fr.rot + (1 - Math.min(1, enter)) * 0.08);
    ctx.scale(0.82 + 0.18 * Math.min(1.04, enter), 0.82 + 0.18 * Math.min(1.04, enter));

    // Polaroid paper frame
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 12;
    drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 6);
    ctx.fillStyle = '#F3EFE6';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Tape strip on top edge
    ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.fillRect(-cardW * 0.16, -cardH / 2 - 7, cardW * 0.32, 14);

    // Photo inner box
    const pad = cardW * 0.08;
    const photoW = cardW - pad * 2;
    const photoH = cardH * 0.68;
    const px = -photoW / 2;
    const py = -cardH / 2 + pad;
    ctx.fillStyle = fr.tint;
    ctx.fillRect(px, py, photoW, photoH);

    // Crisp vector scene artwork inside each polaroid
    ctx.save();
    ctx.strokeStyle = fr.accent;
    ctx.fillStyle = fr.accent;
    if (fr.motif === 'bars') {
      const bars = [0.35, 0.62, 0.48, 0.85];
      const bw = (photoW * 0.65) / bars.length;
      bars.forEach((bh, bi) => {
        const bx = px + photoW * 0.175 + bi * bw * 1.05;
        const hPx = photoH * 0.58 * bh;
        ctx.globalAlpha = alpha * (bi === 3 ? 0.95 : 0.45);
        ctx.fillRect(bx, py + photoH * 0.78 - hPx, bw * 0.72, hPx);
      });
    } else if (fr.motif === 'wave') {
      ctx.lineWidth = 3;
      ctx.beginPath();
      const steps = 10;
      for (let s = 0; s <= steps; s++) {
        const wx = px + photoW * 0.12 + (photoW * 0.76 * s) / steps;
        const wy = py + photoH * (0.72 - (s / steps) * 0.44 + Math.sin(s * 1.4) * 0.08);
        if (s === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();
    } else {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, py + photoH * 0.48, Math.min(photoW, photoH) * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, py + photoH * 0.48, Math.min(photoW, photoH) * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Caption under photo
    const capFont = Math.max(10, Math.round(cardW * 0.085));
    ctx.font = `700 ${capFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const capLines = wrapTextLines(ctx, fr.label, photoW, 2);
    const capY = py + photoH + (cardH - pad - photoH) / 2;
    capLines.forEach((ln, li, arr) => {
      const off = (li - (arr.length - 1) / 2) * (capFont * 1.15);
      ctx.fillText(ln, 0, capY + off);
    });

    // Evidence stamp on last main frame
    if (idx === 2 && segElapsed > 0.55) {
      const stampText = (mg.metric_value || 'TERBUKTI').trim().toUpperCase().slice(0, 12);
      const stampAlpha = easeOutCubic((segElapsed - 0.55) / 0.2);
      ctx.save();
      ctx.globalAlpha = stampAlpha;
      ctx.translate(photoW * 0.18, py + photoH * 0.22);
      ctx.rotate(-0.18);
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2.2;
      const stFont = Math.max(10, Math.round(cardW * 0.082));
      ctx.font = `800 ${stFont}px "JetBrains Mono", monospace`;
      const stW = ctx.measureText(stampText).width + 14;
      drawRoundedRect(ctx, -stW / 2, -stFont * 0.72, stW, stFont * 1.44, 4);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FCA5A5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stampText, 0, 1);
      ctx.restore();
    }

    ctx.restore();
  });
}

/**
 * Template 13: News Article Clipping with Masthead & Animated Highlighter Sweep
 */
function drawNewsArticleClip(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.34);
  const markerSweep = easeOutCubic((segElapsed - 0.24) / 0.56);
  const driftY = Math.sin(segElapsed * 1.4) * 2.5;

  const cardW = isPortrait ? w * 0.88 : w * 0.74;
  const cardH = isPortrait ? h * 0.46 : h * 0.62;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47) + driftY);
  ctx.rotate(-0.014 + (1 - easeOutCubic(segElapsed / 0.38)) * 0.032);
  ctx.scale(0.87 + 0.13 * enter, 0.87 + 0.13 * enter);

  // Soft clipping shadow + warm newsprint surface
  ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 10);
  ctx.fillStyle = theme.isSaas ? '#F8FAFC' : '#F7F3E8';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Top accent media strip
  const padX = cardW * 0.075;
  const padY = cardH * 0.1;
  const innerW = cardW - padX * 2;
  const topY = cardY + padY;

  // Media masthead pill + live indicator
  const badgeH = Math.max(20, Math.round(cardH * 0.085));
  const badgeW = Math.min(innerW * 0.42, Math.max(92, cardW * 0.26));
  drawRoundedRect(ctx, cardX + padX, topY, badgeW, badgeH, 5);
  ctx.fillStyle = '#0F172A';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cardX + padX + 12, topY + badgeH / 2, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#EF4444';
  ctx.fill();

  const outletFont = Math.max(9, Math.round(badgeH * 0.48));
  ctx.font = `800 ${outletFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    (mg.kicker || 'MEDIA REPORT').toUpperCase().slice(0, 16),
    cardX + padX + 21,
    topY + badgeH / 2 + 0.5
  );

  // Date / issue label on top right
  ctx.font = `600 ${Math.max(10, Math.round(cardW * 0.024))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'right';
  ctx.fillText((mg.metric_value || 'EDISI TERBARU').toUpperCase().slice(0, 18), cardX + cardW - padX, topY + badgeH / 2 + 0.5);

  // Divider line under masthead
  const ruleY = topY + badgeH + 10;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(cardX + padX, ruleY, innerW, 2);

  // Article Headline with automatic highlighter sweep
  const headlineSize = Math.max(17, Math.round(cardW * (isPortrait ? 0.062 : 0.05)));
  ctx.font = `800 ${headlineSize}px ${theme.headingFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const headlineText =
    mg.title || 'Perubahan Strategi Konten Mendorong Kenaikan Retensi Penonton Hingga 3x Lipat';
  const lines = wrapTextLines(ctx, headlineText, innerW, 3);
  const lineH = headlineSize * 1.28;
  const titleTop = ruleY + Math.max(12, cardH * 0.055);
  const hlLower = (mg.highlight_text || '').toLowerCase().trim();
  const markerColor = theme.highlightColor || '#FACC15';

  lines.forEach((line, idx) => {
    const ly = titleTop + idx * lineH;
    const lw = ctx.measureText(line).width;
    const isMatch = hlLower
      ? line.toLowerCase().includes(hlLower) || idx === 1
      : idx === 0 || idx === 1;

    if (isMatch && markerSweep > 0.02) {
      ctx.save();
      ctx.fillStyle = markerColor;
      ctx.globalAlpha = 0.88;
      drawRoundedRect(
        ctx,
        cardX + padX - 5,
        ly + headlineSize * 0.08,
        Math.min(innerW + 10, lw + 10) * markerSweep,
        headlineSize * 0.96,
        3
      );
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#0F172A';
    ctx.fillText(line, cardX + padX, ly);
  });

  // Sub-excerpt & column skeleton lines
  const subTop = titleTop + lines.length * lineH + Math.max(12, cardH * 0.05);
  const subFont = Math.max(11, Math.round(cardW * 0.029));
  ctx.font = `500 ${subFont}px ${theme.sansFont}`;
  ctx.fillStyle = '#475569';
  const subLines = wrapTextLines(
    ctx,
    mg.metric_label || mg.highlight_text || 'Laporan riset industri digital mencatat perubahan pola konsumsi video pendek.',
    innerW,
    2
  );
  subLines.forEach((ln, idx) => {
    const sy = subTop + idx * (subFont * 1.35);
    if (sy + subFont < cardY + cardH - padY) {
      ctx.fillText(ln, cardX + padX, sy);
    }
  });

  ctx.restore();
}

/**
 * Template 14: Sequential 2-3 Bubble Chat Exchange (WhatsApp / iMessage Style)
 */
function drawChatBubbleExchange(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const cardW = isPortrait ? w * 0.9 : w * 0.72;
  const cardH = isPortrait ? h * 0.5 : h * 0.68;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;
  const enter = easeOutBack(segElapsed / 0.3);

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.9 + 0.1 * enter, 0.9 + 0.1 * enter);

  // Frosted modern messenger shell
  ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = theme.isGlass ? 'rgba(18, 24, 38, 0.9)' : '#0E1420';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = theme.isSaas ? 'rgba(99, 102, 241, 0.45)' : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  // Top Contact Pill Header
  const headerH = Math.max(38, cardH * 0.14);
  drawRoundedRect(ctx, cardX, cardY, cardW, headerH, 20);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.fillRect(cardX, cardY + headerH - 12, cardW, 12);

  const avR = Math.max(11, headerH * 0.28);
  const avX = cardX + 18 + avR;
  const avY = cardY + headerH / 2;
  ctx.beginPath();
  ctx.arc(avX, avY, avR, 0, Math.PI * 2);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();

  const contactName = (mg.kicker || 'Tim Strategi').trim();
  ctx.font = `800 ${Math.round(avR * 0.9)}px ${theme.sansFont}`;
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(contactName.charAt(0).toUpperCase() || 'T', avX, avY + 0.5);

  const nameFont = Math.max(12, Math.round(cardW * 0.032));
  ctx.textAlign = 'left';
  ctx.font = `700 ${nameFont}px ${theme.sansFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.fillText(contactName.slice(0, 26), avX + avR + 10, avY - nameFont * 0.34);

  const isTyping = segElapsed >= 0.26 && segElapsed <= 0.46;
  ctx.font = `600 ${Math.max(10, Math.round(nameFont * 0.72))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = isTyping ? theme.highlightColor : '#4ADE80';
  ctx.fillText(isTyping ? 'mengetik...' : 'online', avX + avR + 10, avY + nameFont * 0.48);

  const padX = cardW * 0.055;
  const maxBubbleW = cardW * 0.76;
  const msgFont = Math.max(12, Math.round(cardW * (isPortrait ? 0.036 : 0.029)));
  const lineH = msgFont * 1.3;
  let cursorY = cardY + headerH + Math.max(14, cardH * 0.055);

  const bubbles: Array<{ text: string; isSelf: boolean; delay: number; time: string }> = [
    {
      text: mg.compare_left || 'Kenapa audiens kita sering drop di detik awal?',
      isSelf: false,
      delay: 0.06,
      time: '09:41',
    },
    {
      text: mg.highlight_text || 'Karena visualnya belum ganti tiap 3 detik!',
      isSelf: true,
      delay: 0.45,
      time: '09:41',
    },
    {
      text: mg.compare_right || mg.title || 'Siap, langsung terapkan B-Roll dinamis sekarang.',
      isSelf: false,
      delay: 0.9,
      time: '09:42',
    },
  ];

  bubbles.forEach((b) => {
    const p = easeOutBack((segElapsed - b.delay) / 0.32);
    const alpha = easeOutCubic((segElapsed - b.delay) / 0.2);
    if (alpha <= 0.01) return;

    ctx.font = `600 ${msgFont}px ${theme.sansFont}`;
    const lines = wrapTextLines(ctx, b.text, maxBubbleW - 26, 2);
    const longest = Math.max(76, ...lines.map((l) => ctx.measureText(l).width));
    const bubbleW = Math.min(maxBubbleW, longest + 28);
    const bubbleH = lines.length * lineH + 20;
    const bx = b.isSelf ? cardX + cardW - padX - bubbleW : cardX + padX;

    if (cursorY + bubbleH > cardY + cardH - 10) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(b.isSelf ? (1 - Math.min(1, p)) * 16 : (1 - Math.min(1, p)) * -16, 0);

    drawRoundedRect(ctx, bx, cursorY, bubbleW, bubbleH, 14);
    ctx.fillStyle = b.isSelf ? theme.highlightColor : '#1E293B';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = b.isSelf ? '#0B0E14' : theme.primaryColor;
    lines.forEach((ln, li) => {
      ctx.fillText(ln, bx + 13, cursorY + 8 + li * lineH);
    });

    ctx.font = `500 ${Math.max(9, Math.round(msgFont * 0.62))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = b.isSelf ? 'rgba(11, 14, 20, 0.7)' : '#94A3B8';
    ctx.textAlign = 'right';
    ctx.fillText(b.isSelf ? `${b.time} ✓✓` : b.time, bx + bubbleW - 10, cursorY + bubbleH - 12);

    ctx.restore();
    cursorY += bubbleH + Math.max(8, cardH * 0.03);
  });

  ctx.restore();
}

/**
 * Template 15: iOS / macOS Top Push Notification Pop-Up
 */
function drawNotificationPop(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const drop = easeOutBack(segElapsed / 0.34);
  const fade = easeOutCubic(segElapsed / 0.22);

  const bannerW = isPortrait ? w * 0.9 : w * 0.74;
  const bannerH = isPortrait ? Math.max(92, h * 0.16) : Math.max(96, h * 0.25);
  const targetY = isPortrait ? h * 0.22 : h * 0.26;
  const startOffsetY = (1 - Math.min(1.06, drop)) * -42;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(w / 2, targetY + startOffsetY);

  // Stacked subtle secondary card behind main notification
  ctx.save();
  ctx.globalAlpha = fade * 0.45;
  ctx.translate(0, bannerH * 0.18);
  ctx.scale(0.93, 0.93);
  drawRoundedRect(ctx, -bannerW / 2, 0, bannerW, bannerH, 20);
  ctx.fillStyle = '#182234';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Main iOS/macOS Frosted Glass Notification Banner
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, -bannerW / 2, 0, bannerW, bannerH, 20);
  ctx.fillStyle = theme.isGlass ? 'rgba(26, 33, 48, 0.94)' : '#141B29';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = theme.isSaas ? theme.highlightColor : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  const pad = Math.max(14, bannerW * 0.042);
  const iconSize = Math.max(36, bannerH * 0.48);
  const iconX = -bannerW / 2 + pad;
  const iconY = (bannerH - iconSize) / 2;

  // App Icon Tile
  drawRoundedRect(ctx, iconX, iconY, iconSize, iconSize, 12);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();

  // Crisp bell / bolt mark inside app icon
  ctx.save();
  ctx.translate(iconX + iconSize / 2, iconY + iconSize / 2);
  ctx.fillStyle = '#0B0E14';
  ctx.beginPath();
  ctx.arc(0, -iconSize * 0.04, iconSize * 0.2, Math.PI, 0);
  ctx.lineTo(iconSize * 0.24, iconSize * 0.16);
  ctx.lineTo(-iconSize * 0.24, iconSize * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, iconSize * 0.22, iconSize * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const textX = iconX + iconSize + pad * 0.85;
  const textMaxW = bannerW - (textX - -bannerW / 2) - pad;

  // Top row: App/Sender Name + Timestamp
  const appFont = Math.max(11, Math.round(bannerW * 0.026));
  ctx.font = `700 ${appFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText((mg.kicker || 'NOTIFIKASI MASUK').toUpperCase().slice(0, 22), textX, pad * 0.9);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.fillText('Baru saja', bannerW / 2 - pad, pad * 0.9);

  // Notification Title + Optional Highlighted Metric Pill
  const titleFont = Math.max(14, Math.round(bannerW * (isPortrait ? 0.04 : 0.033)));
  ctx.font = `800 ${titleFont}px ${theme.sansFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.textAlign = 'left';
  const titleY = pad * 0.9 + appFont + 5;
  const metricText = (mg.metric_value || '').trim();
  const titleLines = wrapTextLines(
    ctx,
    mg.title || 'Penjualan Baru Dikonfirmasi',
    metricText ? textMaxW * 0.72 : textMaxW,
    1
  );
  ctx.fillText(titleLines[0] || '', textX, titleY);

  if (metricText) {
    const pillFont = Math.max(11, Math.round(titleFont * 0.82));
    ctx.font = `800 ${pillFont}px "JetBrains Mono", monospace`;
    const pillW = Math.min(textMaxW * 0.4, ctx.measureText(metricText).width + 16);
    const pillH = pillFont * 1.5;
    const pillX = bannerW / 2 - pad - pillW;
    drawRoundedRect(ctx, pillX, titleY - 1, pillW, pillH, 999);
    ctx.fillStyle = theme.highlightColor;
    ctx.fill();
    ctx.fillStyle = '#0B0E14';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(metricText.slice(0, 14), pillX + pillW / 2, titleY - 1 + pillH / 2 + 0.5);
  }

  // Detail body line
  const subFont = Math.max(11, Math.round(bannerW * 0.029));
  ctx.font = `500 ${subFont}px ${theme.sansFont}`;
  ctx.fillStyle = '#CBD5E1';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const detailText = mg.highlight_text || mg.metric_label || 'Konversi naik signifikan setelah hook 3 detik.';
  const detailLines = wrapTextLines(ctx, detailText, textMaxW, 2);
  detailLines.forEach((ln, idx) => {
    const dy = titleY + titleFont + 6 + idx * (subFont * 1.25);
    if (dy + subFont < bannerH - 8) {
      ctx.fillText(ln, textX, dy);
    }
  });

  ctx.restore();
}

/**
 * Template 16: Animated Donut / Radial Progress Metric Card
 */
function parseDonutPercentage(rawValue: string): { targetPct: number; displayLabel: string } {
  const cleaned = (rawValue || '').trim();
  if (!cleaned) return { targetPct: 78, displayLabel: '78%' };

  const ratioMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
  if (ratioMatch) {
    const num = parseFloat(ratioMatch[1].replace(',', '.'));
    const den = parseFloat(ratioMatch[2].replace(',', '.'));
    if (den > 0) {
      return {
        targetPct: Math.min(100, Math.max(5, Math.round((num / den) * 100))),
        displayLabel: cleaned,
      };
    }
  }

  const numMatch = cleaned.match(/\d+(?:[.,]\d+)?/);
  if (numMatch) {
    const val = parseFloat(numMatch[0].replace(',', '.'));
    const pct = val <= 10 && !cleaned.includes('%') ? Math.round(val * 10) : Math.round(val);
    return {
      targetPct: Math.min(100, Math.max(5, pct)),
      displayLabel: cleaned.includes('%') ? cleaned : `${Math.min(100, Math.max(5, pct))}%`,
    };
  }

  return { targetPct: 78, displayLabel: cleaned };
}

function drawDonutProgressMetric(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.34);
  const sweepProg = easeOutCubic((segElapsed - 0.1) / 0.85);

  const cardW = isPortrait ? w * 0.86 : w * 0.68;
  const cardH = isPortrait ? h * 0.48 : h * 0.66;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);

  // Card Container
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = theme.isGlass ? 'rgba(18, 25, 38, 0.9)' : '#101622';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = theme.isSaas ? 'rgba(99, 102, 241, 0.45)' : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  // Top Kicker
  const pad = Math.max(16, cardW * 0.065);
  const kickerFont = Math.max(11, Math.round(cardW * 0.028));
  ctx.font = `700 ${kickerFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = theme.highlightColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText((mg.kicker || 'METRIK KINERJA').toUpperCase().slice(0, 28), 0, cardY + pad);

  // Donut Ring Geometry
  const { targetPct, displayLabel } = parseDonutPercentage(mg.metric_value || '84%');
  const currentPct = targetPct * sweepProg;
  const radius = Math.min(cardW * 0.25, cardH * 0.25);
  const strokeW = Math.max(11, radius * 0.24);
  const centerY = cardY + cardH * 0.44;

  // Track Ring
  ctx.beginPath();
  ctx.arc(0, centerY, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = strokeW;
  ctx.stroke();

  // Animated Progress Arc
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + (Math.PI * 2 * currentPct) / 100;
  if (currentPct > 0.5) {
    ctx.save();
    ctx.shadowColor = theme.highlightColor;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(0, centerY, radius, startAngle, endAngle);
    ctx.strokeStyle = theme.highlightColor;
    ctx.lineWidth = strokeW;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Glowing tip highlight dot
    const tipX = Math.cos(endAngle) * radius;
    const tipY = centerY + Math.sin(endAngle) * radius;
    ctx.beginPath();
    ctx.arc(tipX, tipY, strokeW * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  }

  // Center Animated Number
  const valFont = Math.max(22, Math.round(radius * 0.68));
  ctx.font = `900 ${valFont}px ${theme.headingFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const shownText =
    sweepProg > 0.96 && !displayLabel.endsWith('%')
      ? displayLabel
      : `${Math.round(currentPct)}%`;
  ctx.fillText(shownText, 0, centerY + 1);

  // Title & Metric Label Below Donut
  const titleFont = Math.max(14, Math.round(cardW * (isPortrait ? 0.045 : 0.036)));
  ctx.font = `700 ${titleFont}px ${theme.sansFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.textBaseline = 'top';
  const titleY = centerY + radius + strokeW * 0.6 + Math.max(12, cardH * 0.04);
  const titleLines = wrapTextLines(ctx, mg.title || 'Tingkat Retensi Penonton', cardW - pad * 2, 2);
  titleLines.forEach((ln, idx) => {
    ctx.fillText(ln, 0, titleY + idx * (titleFont * 1.24));
  });

  const subFont = Math.max(11, Math.round(cardW * 0.029));
  ctx.font = `500 ${subFont}px ${theme.sansFont}`;
  ctx.fillStyle = '#94A3B8';
  const subY = titleY + titleLines.length * (titleFont * 1.24) + 6;
  if (subY + subFont < cardY + cardH - 10) {
    ctx.fillText(
      (mg.metric_label || mg.highlight_text || 'Dibandingkan rata-rata baseline').slice(0, 42),
      0,
      subY
    );
  }

  ctx.restore();
}

/**
 * Template 17: Minimalist Browser Frame with Smooth Vertical Scrolling Content
 */
function drawBrowserFrameScroll(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.34);
  const scrollProg = easeOutCubic(Math.max(0, (segElapsed - 0.18) / 1.9));

  const winW = isPortrait ? w * 0.9 : w * 0.78;
  const winH = isPortrait ? h * 0.5 : h * 0.68;
  const winX = -winW / 2;
  const winY = -winH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.89 + 0.11 * enter, 0.89 + 0.11 * enter);

  // Browser shell
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, winX, winY, winW, winH, 16);
  ctx.fillStyle = theme.isEditorial ? '#FAF8F2' : '#0F1522';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = theme.isSaas ? theme.highlightColor : 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  // Top browser chrome bar
  const barH = Math.max(34, winH * 0.13);
  drawRoundedRect(ctx, winX, winY, winW, barH, 16);
  ctx.fillStyle = theme.isEditorial ? '#EFECE3' : '#161E2E';
  ctx.fill();
  ctx.fillRect(winX, winY + barH - 12, winW, 12);

  // Window dots
  const dotR = Math.max(3.8, barH * 0.13);
  ['#EF4444', '#F59E0B', '#22C55E'].forEach((c, i) => {
    ctx.beginPath();
    ctx.arc(winX + 18 + i * (dotR * 3), winY + barH / 2, dotR, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  });

  // Address bar pill
  const urlW = winW * 0.62;
  const urlH = barH * 0.58;
  const urlX = -urlW / 2 + winW * 0.04;
  const urlY = winY + (barH - urlH) / 2;
  drawRoundedRect(ctx, urlX, urlY, urlW, urlH, 8);
  ctx.fillStyle = theme.isEditorial ? 'rgba(15, 23, 42, 0.08)' : 'rgba(11, 14, 20, 0.72)';
  ctx.fill();

  const urlFont = Math.max(10, Math.round(urlH * 0.45));
  ctx.font = `600 ${urlFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = theme.isEditorial ? '#475569' : '#94A3B8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    (mg.kicker || 'https://artikel-riset.id/analisis').toLowerCase().slice(0, 34),
    urlX + urlW / 2,
    urlY + urlH / 2 + 0.5
  );

  // Scrollable Viewport Clip
  const viewX = winX;
  const viewY = winY + barH;
  const viewW = winW;
  const viewH = winH - barH;
  const pad = winW * 0.07;
  const innerW = viewW - pad * 2 - 10;

  ctx.save();
  drawRoundedRect(ctx, viewX, viewY, viewW, viewH, 14);
  ctx.clip();

  const maxScroll = viewH * 0.34;
  const scrollOffset = scrollProg * maxScroll;
  let curY = viewY + pad * 0.75 - scrollOffset;

  // Tag Pill
  const tagText = (mg.metric_value || 'LAPORAN WEB').toUpperCase().slice(0, 22);
  const tagFont = Math.max(10, Math.round(winW * 0.025));
  ctx.font = `700 ${tagFont}px "JetBrains Mono", monospace`;
  const tagW = Math.min(innerW, ctx.measureText(tagText).width + 18);
  const tagH = tagFont * 1.75;
  drawRoundedRect(ctx, viewX + pad, curY, tagW, tagH, 6);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tagText, viewX + pad + 9, curY + tagH / 2 + 0.5);
  curY += tagH + 12;

  // Webpage Title
  const hFont = Math.max(16, Math.round(winW * (isPortrait ? 0.052 : 0.042)));
  ctx.font = `800 ${hFont}px ${theme.headingFont}`;
  ctx.fillStyle = theme.isEditorial ? '#0F172A' : theme.primaryColor;
  ctx.textBaseline = 'top';
  const titleLines = wrapTextLines(
    ctx,
    mg.title || 'Mengapa Halaman Web Modern Fokus pada Kejelasan Visual',
    innerW,
    2
  );
  titleLines.forEach((ln) => {
    ctx.fillText(ln, viewX + pad, curY);
    curY += hFont * 1.26;
  });
  curY += 10;

  // Highlighted Callout Box inside Webpage
  const hlText =
    mg.highlight_text || 'Struktur informasi yang ringkas meningkatkan konversi membaca hingga 2.4x.';
  const bodyFont = Math.max(12, Math.round(winW * 0.032));
  ctx.font = `600 ${bodyFont}px ${theme.sansFont}`;
  const hlLines = wrapTextLines(ctx, hlText, innerW - 26, 3);
  const boxH = hlLines.length * (bodyFont * 1.32) + 20;
  drawRoundedRect(ctx, viewX + pad, curY, innerW, boxH, 10);
  ctx.fillStyle = theme.isEditorial ? 'rgba(250, 204, 21, 0.2)' : 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.fillStyle = theme.highlightColor;
  ctx.fillRect(viewX + pad, curY + 6, 4, boxH - 12);

  ctx.fillStyle = theme.isEditorial ? '#0F172A' : '#F8FAFC';
  hlLines.forEach((ln, idx) => {
    ctx.fillText(ln, viewX + pad + 16, curY + 10 + idx * (bodyFont * 1.32));
  });
  curY += boxH + 14;

  // Extra scrolled section below callout
  const subFont = Math.max(11, Math.round(winW * 0.028));
  ctx.font = `500 ${subFont}px ${theme.sansFont}`;
  ctx.fillStyle = theme.isEditorial ? '#475569' : '#94A3B8';
  const subLines = wrapTextLines(
    ctx,
    mg.metric_label || 'Pengguna memindai judul utama dan blok sorotan dalam 3 detik pertama saat membuka halaman.',
    innerW,
    2
  );
  subLines.forEach((ln) => {
    ctx.fillText(ln, viewX + pad, curY);
    curY += subFont * 1.35;
  });
  curY += 10;

  // Subtle web UI skeleton bars at bottom
  [0.92, 0.76, 0.58].forEach((wf) => {
    drawRoundedRect(ctx, viewX + pad, curY, innerW * wf, 8, 4);
    ctx.fillStyle = theme.isEditorial ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.16)';
    ctx.fill();
    curY += 15;
  });

  // Animated Scrollbar Track & Thumb on right edge
  const trackX = viewX + viewW - 10;
  const trackY = viewY + 10;
  const trackH = viewH - 20;
  drawRoundedRect(ctx, trackX, trackY, 4, trackH, 2);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.fill();

  const thumbH = Math.max(26, trackH * 0.38);
  const thumbY = trackY + (trackH - thumbH) * scrollProg;
  drawRoundedRect(ctx, trackX, thumbY, 4, thumbH, 2);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

/**
 * Template 18: 2-Column Split Pros vs Cons / Myth vs Fact with Animated Check & Cross Icons
 */
function drawSplitProsCons(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enterHead = easeOutCubic(segElapsed / 0.24);
  const enterLeft = easeOutBack((segElapsed - 0.08) / 0.32);
  const enterRight = easeOutBack((segElapsed - 0.22) / 0.32);
  const iconProg = easeOutCubic((segElapsed - 0.3) / 0.28);

  const padX = w * 0.06;
  const headY = h * (isPortrait ? 0.14 : 0.12);

  ctx.save();
  ctx.globalAlpha = enterHead;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const kickerFont = Math.max(11, Math.round(Math.min(w, h) * 0.023));
  ctx.font = `700 ${kickerFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = theme.highlightColor;
  ctx.fillText((mg.kicker || 'MITOS VS FAKTA').toUpperCase().slice(0, 28), w / 2, headY);

  const titleFont = Math.max(18, Math.round(Math.min(w, h) * 0.044));
  ctx.font = `800 ${titleFont}px ${theme.headingFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.fillText(mg.title || 'Kelebihan vs Kekurangan', w / 2, headY + kickerFont + 8);
  ctx.restore();

  const colsTop = headY + kickerFont + titleFont + (isPortrait ? 26 : 22);
  const gap = Math.max(10, w * 0.028);
  const colW = (w - padX * 2 - gap) / 2;
  const colH = isPortrait ? h * 0.39 : h * 0.56;
  const leftX = padX;
  const rightX = padX + colW + gap;

  const parseColumnPoints = (raw: string, fallback: string[]) => {
    const parts = raw
      .split(/\n|\||;/)
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.length > 0 ? parts.slice(0, 3) : fallback;
  };

  const leftItems = parseColumnPoints(mg.compare_left || '', ['Visual datar & monoton', 'Penonton cepat bosan']);
  const rightItems = parseColumnPoints(mg.compare_right || '', ['Hook visual tiap 3 detik', 'Retensi meningkat tajam']);

  const drawColumnCard = (
    x: number,
    isPro: boolean,
    enter: number,
    items: string[],
    headerText: string
  ) => {
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, enter));
    ctx.translate(0, (1 - Math.min(1.04, enter)) * 22);

    drawRoundedRect(ctx, x, colsTop, colW, colH, 14);
    ctx.fillStyle = isPro ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)';
    ctx.fill();
    ctx.strokeStyle = isPro ? '#22C55E' : '#EF4444';
    ctx.lineWidth = theme.isSaas ? 1.5 : 2;
    ctx.stroke();

    // Header badge inside column
    const cPad = colW * 0.09;
    const badgeR = Math.max(12, Math.round(colW * 0.085));
    const bx = x + cPad + badgeR;
    const by = colsTop + cPad + badgeR;

    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = isPro ? 'rgba(34, 197, 94, 0.24)' : 'rgba(239, 68, 68, 0.24)';
    ctx.fill();

    // Animated Check or Cross glyph
    if (iconProg > 0.05) {
      ctx.strokeStyle = isPro ? '#4ADE80' : '#F87171';
      ctx.lineWidth = Math.max(2.2, badgeR * 0.2);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const s = badgeR * 0.45 * Math.min(1, iconProg);
      ctx.beginPath();
      if (isPro) {
        ctx.moveTo(bx - s * 0.85, by + s * 0.05);
        ctx.lineTo(bx - s * 0.15, by + s * 0.7);
        ctx.lineTo(bx + s * 0.9, by - s * 0.65);
      } else {
        ctx.moveTo(bx - s * 0.7, by - s * 0.7);
        ctx.lineTo(bx + s * 0.7, by + s * 0.7);
        ctx.moveTo(bx + s * 0.7, by - s * 0.7);
        ctx.lineTo(bx - s * 0.7, by + s * 0.7);
      }
      ctx.stroke();
    }

    const colHeadFont = Math.max(11, Math.round(colW * 0.072));
    ctx.font = `800 ${colHeadFont}px "JetBrains Mono", monospace`;
    ctx.fillStyle = isPro ? '#4ADE80' : '#FCA5A5';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(headerText, bx + badgeR + 8, by + 0.5);

    // Bullet points
    const itemFont = Math.max(12, Math.round(colW * (isPortrait ? 0.078 : 0.06)));
    ctx.font = `700 ${itemFont}px ${theme.sansFont}`;
    ctx.fillStyle = theme.primaryColor;
    ctx.textBaseline = 'top';
    let itemY = by + badgeR + Math.max(14, colH * 0.075);

    items.forEach((pt) => {
      const lines = wrapTextLines(ctx, pt, colW - cPad * 2 - 14, 2);
      ctx.fillStyle = isPro ? '#4ADE80' : '#F87171';
      ctx.fillText(isPro ? '✓' : '✕', x + cPad, itemY);
      ctx.fillStyle = '#F8FAFC';
      lines.forEach((ln, li) => {
        ctx.fillText(ln, x + cPad + Math.max(14, itemFont * 0.95), itemY + li * (itemFont * 1.25));
      });
      itemY += lines.length * (itemFont * 1.25) + Math.max(10, colH * 0.05);
    });

    ctx.restore();
  };

  drawColumnCard(leftX, false, enterLeft, leftItems, 'KONTRA');
  drawColumnCard(rightX, true, enterRight, rightItems, 'PRO');
}

/**
 * Template 19: Modern Glossary / Dictionary Definition Card
 */
function drawDefinitionCard(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.34);
  const lineSweep = easeOutCubic((segElapsed - 0.18) / 0.45);

  const cardW = isPortrait ? w * 0.88 : w * 0.74;
  const cardH = isPortrait ? h * 0.44 : h * 0.6;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);

  // Dictionary Card Container
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = theme.isEditorial ? '#F6F2E7' : theme.isGlass ? 'rgba(20, 27, 42, 0.92)' : '#101622';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = theme.isEditorial
    ? 'rgba(15, 23, 42, 0.18)'
    : theme.isSaas
    ? theme.highlightColor
    : 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  const pad = cardW * 0.08;
  const innerW = cardW - pad * 2;
  let curY = cardY + pad * 0.95;

  // Category pill + Phonetic pronunciation tag
  const catText = (mg.kicker || 'ISTILAH · NOMINA').toUpperCase().slice(0, 22);
  const catFont = Math.max(10, Math.round(cardW * 0.026));
  ctx.font = `700 ${catFont}px "JetBrains Mono", monospace`;
  const pillW = Math.min(innerW * 0.55, ctx.measureText(catText).width + 18);
  const pillH = catFont * 1.85;
  drawRoundedRect(ctx, cardX + pad, curY, pillW, pillH, 999);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(catText, cardX + pad + pillW / 2, curY + pillH / 2 + 0.5);

  const phonetic = (mg.metric_value || '/re·ten·si/').trim();
  ctx.font = `500 ${Math.max(11, Math.round(cardW * 0.03))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = theme.isEditorial ? '#64748B' : '#94A3B8';
  ctx.textAlign = 'right';
  ctx.fillText(phonetic.slice(0, 22), cardX + cardW - pad, curY + pillH / 2 + 0.5);
  curY += pillH + Math.max(14, cardH * 0.06);

  // Main Headword
  const wordFont = Math.max(24, Math.round(cardW * (isPortrait ? 0.082 : 0.066)));
  ctx.font = `900 ${wordFont}px ${theme.headingFont}`;
  ctx.fillStyle = theme.isEditorial ? '#0F172A' : theme.primaryColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const wordLines = wrapTextLines(ctx, mg.title || 'Retensi Audiens', innerW, 2);
  wordLines.forEach((ln) => {
    ctx.fillText(ln, cardX + pad, curY);
    curY += wordFont * 1.15;
  });

  // Animated accent bar under headword
  curY += 6;
  ctx.fillStyle = theme.highlightColor;
  ctx.fillRect(cardX + pad, curY, Math.min(innerW * 0.45, 140) * lineSweep, 4);
  curY += Math.max(16, cardH * 0.07);

  // Definition description
  const defFont = Math.max(13, Math.round(cardW * (isPortrait ? 0.041 : 0.034)));
  ctx.font = `500 ${defFont}px ${theme.sansFont}`;
  ctx.fillStyle = theme.isEditorial ? '#334155' : '#CBD5E1';
  const defText =
    mg.highlight_text ||
    mg.metric_label ||
    'Kemampuan konten mempertahankan perhatian penonton dari detik pertama hingga akhir.';
  const defLines = wrapTextLines(ctx, defText, innerW, 3);
  defLines.forEach((ln) => {
    if (curY + defFont < cardY + cardH - pad * 0.7) {
      ctx.fillText(ln, cardX + pad, curY);
      curY += defFont * 1.38;
    }
  });

  ctx.restore();
}

/**
 * Template 20: Dynamic Step Indicator + Animated Horizontal Progress Bar ("Langkah 2 dari 4")
 */
function parseStepRatio(rawValue: string): { current: number; total: number; label: string } {
  const cleaned = (rawValue || '').trim();
  const slashMatch = cleaned.match(/(\d+)\s*(?:\/|dari|of)\s*(\d+)/i);
  if (slashMatch) {
    const total = Math.min(8, Math.max(2, parseInt(slashMatch[2], 10)));
    const current = Math.min(total, Math.max(1, parseInt(slashMatch[1], 10)));
    return { current, total, label: `LANGKAH ${current} DARI ${total}` };
  }
  const singleNum = cleaned.match(/\d+/);
  if (singleNum) {
    const current = Math.min(6, Math.max(1, parseInt(singleNum[0], 10)));
    const total = Math.max(4, current);
    return { current, total, label: `LANGKAH ${current} DARI ${total}` };
  }
  return { current: 2, total: 4, label: 'LANGKAH 2 DARI 4' };
}

function drawStepProgressBar(
  ctx: CanvasRenderingContext2D,
  mg: BRollMotionGraphic,
  segElapsed: number,
  w: number,
  h: number,
  theme: ResolvedBRollTheme
) {
  drawEditorialGridBackdrop(ctx, w, h, segElapsed);

  const isPortrait = h > w;
  const enter = easeOutBack(segElapsed / 0.32);
  const barProg = easeOutCubic((segElapsed - 0.12) / 0.72);

  const cardW = isPortrait ? w * 0.88 : w * 0.76;
  const cardH = isPortrait ? h * 0.36 : h * 0.52;
  const cardX = -cardW / 2;
  const cardY = -cardH / 2;

  ctx.save();
  ctx.translate(w / 2, h * (isPortrait ? 0.43 : 0.47));
  ctx.scale(0.89 + 0.11 * enter, 0.89 + 0.11 * enter);

  // Card surface
  ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = theme.isGlass ? 'rgba(18, 25, 38, 0.92)' : '#101622';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = theme.isSaas ? theme.highlightColor : 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = theme.isSaas ? 1.5 : 1.25;
  ctx.stroke();

  const pad = cardW * 0.075;
  const innerW = cardW - pad * 2;
  const { current, total, label } = parseStepRatio(mg.metric_value || '2/4');

  // Top row: Kicker & Step Counter Pill
  const topY = cardY + pad * 0.9;
  const kickerFont = Math.max(10, Math.round(cardW * 0.025));
  ctx.font = `700 ${kickerFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText((mg.kicker || 'PROGRES EKSEKUSI').toUpperCase().slice(0, 24), cardX + pad, topY + 11);

  const badgeW = Math.min(innerW * 0.52, ctx.measureText(label).width + 20);
  const badgeH = kickerFont * 1.9;
  drawRoundedRect(ctx, cardX + cardW - pad - badgeW, topY, badgeW, badgeH, 999);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();
  ctx.fillStyle = '#0B0E14';
  ctx.textAlign = 'center';
  ctx.fillText(label, cardX + cardW - pad - badgeW / 2, topY + badgeH / 2 + 0.5);

  // Main Active Step Title
  const titleFont = Math.max(18, Math.round(cardW * (isPortrait ? 0.058 : 0.046)));
  ctx.font = `800 ${titleFont}px ${theme.headingFont}`;
  ctx.fillStyle = theme.primaryColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const titleY = topY + badgeH + Math.max(14, cardH * 0.075);
  const titleLines = wrapTextLines(
    ctx,
    mg.title || 'Susun Alur Visual & B-Roll Dinamis',
    innerW,
    2
  );
  titleLines.forEach((ln, idx) => {
    ctx.fillText(ln, cardX + pad, titleY + idx * (titleFont * 1.24));
  });

  // Animated Horizontal Progress Bar + Step Milestones
  const barY = cardY + cardH - pad - Math.max(36, cardH * 0.22);
  const barH = Math.max(10, Math.round(cardH * 0.055));
  const targetRatio = current / total;
  const prevRatio = Math.max(0, (current - 1) / total);
  const animRatio = prevRatio + (targetRatio - prevRatio) * barProg;

  drawRoundedRect(ctx, cardX + pad, barY, innerW, barH, 999);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.fill();

  const fillW = Math.max(barH, innerW * animRatio);
  ctx.save();
  ctx.shadowColor = theme.highlightColor;
  ctx.shadowBlur = 14;
  drawRoundedRect(ctx, cardX + pad, barY, fillW, barH, 999);
  ctx.fillStyle = theme.highlightColor;
  ctx.fill();
  ctx.restore();

  // Step milestone dots along bar
  for (let i = 1; i <= total; i++) {
    const nx = cardX + pad + (innerW * i) / total;
    const ny = barY + barH / 2;
    const reached = i < current || (i === current && barProg > 0.72);
    const dotR = i === current ? barH * 0.95 : barH * 0.65;
    ctx.beginPath();
    ctx.arc(nx, ny, dotR, 0, Math.PI * 2);
    ctx.fillStyle = reached ? '#FFFFFF' : '#1E293B';
    ctx.fill();
    ctx.strokeStyle = reached ? theme.highlightColor : '#475569';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Sub-note under progress bar
  const subFont = Math.max(11, Math.round(cardW * 0.028));
  ctx.font = `500 ${subFont}px ${theme.sansFont}`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    (mg.highlight_text || mg.metric_label || `${Math.round(animRatio * 100)}% selesai · lanjut ke tahap berikutnya`).slice(0, 48),
    cardX + pad,
    barY + barH + Math.max(12, cardH * 0.05)
  );

  ctx.restore();
}

export function hasActiveMotionGraphic(seg: EditSegment | null | undefined): boolean {
  if (!seg || !seg.b_roll.needed) return false;
  const tpl = seg.b_roll.motion_graphic?.template;
  return Boolean(tpl && tpl !== 'none');
}

/**
 * Shared 60fps Canvas renderer for trending animated B-Roll motion graphics.
 * Used identically by both PreviewMonitor (live preview) and videoRenderer (1080p export).
 */
export function drawMotionGraphicBRoll(
  ctx: CanvasRenderingContext2D,
  seg: EditSegment,
  segElapsed: number,
  width: number,
  height: number,
  accentColor = '#FACC15',
  isOverlay = false,
  styleProfile?: StyleProfile
): void {
  const mg = seg.b_roll.motion_graphic;
  if (!mg || mg.template === 'none') return;

  const theme = resolveBRollTheme(accentColor, styleProfile);
  const effectiveAccent = theme.highlightColor;

  activeOverlayBackdrop = isOverlay;
  try {
    switch (mg.template) {
      case 'headline_highlight':
        drawHeadlineHighlight(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'trend_chart':
        drawTrendChart(ctx, mg, segElapsed, width, height);
        break;
      case 'big_stat':
        drawBigStat(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'comparison_card':
        drawComparisonCard(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'social_proof_card':
        drawSocialProofCard(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'checklist_steps':
        drawChecklistSteps(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'kinetic_quote':
        drawKineticQuote(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'roadmap_timeline':
        drawRoadmapTimeline(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'dashboard_mockup':
        drawDashboardMockup(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'chat_popup':
        drawChatPopup(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'search_bar':
        drawSearchBar(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'photo_collage':
        drawPhotoCollage(ctx, mg, segElapsed, width, height, effectiveAccent);
        break;
      case 'news_article_clip':
        drawNewsArticleClip(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'chat_bubble_exchange':
        drawChatBubbleExchange(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'notification_pop':
        drawNotificationPop(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'donut_progress_metric':
        drawDonutProgressMetric(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'browser_frame_scroll':
        drawBrowserFrameScroll(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'split_pros_cons':
        drawSplitProsCons(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'definition_card':
        drawDefinitionCard(ctx, mg, segElapsed, width, height, theme);
        break;
      case 'step_progress_bar':
        drawStepProgressBar(ctx, mg, segElapsed, width, height, theme);
        break;
    }
  } finally {
    activeOverlayBackdrop = false;
  }
}
