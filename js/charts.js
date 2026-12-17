/**
 * Lightweight Pure SVG Budget Burn-Down Line Chart with Data Labels
 */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderBudgetBurnChart(team) {
    var C = global.SPL.Currency;
    var history = team && team.budgetHistory ? team.budgetHistory : [];
    var totalBudget = team ? team.totalBudget : 100;

    if (history.length === 0) {
      return '<div class="empty-state-inline">No deductions recorded for this team yet. Budget remains at ' + esc(C.formatCR(totalBudget)) + '.</div>';
    }

    var width = 640;
    var height = 236;
    var padLeft = 48;
    var padRight = 38;
    var padTop = 34;
    var padBottom = 34;
    var plotW = width - padLeft - padRight;
    var plotH = height - padTop - padBottom;

    var points = [{ label: 'Start', remaining: totalBudget, player: 'Opening Budget' }];
    for (var i = 0; i < history.length; i++) {
      points.push({
        label: history[i].isFixed ? 'Fix' : ('#' + history[i].stepLabel),
        remaining: history[i].remainingAfter,
        player: history[i].playerName + ' (' + C.formatCR(history[i].price) + ')'
      });
    }

    var maxIndex = Math.max(1, points.length - 1);
    var coords = points.map(function (pt, idx) {
      var x = padLeft + (idx / maxIndex) * plotW;
      var ratio = totalBudget > 0 ? Math.max(0, Math.min(1, pt.remaining / totalBudget)) : 0;
      var y = padTop + (1 - ratio) * plotH;
      return { x: x, y: y, pt: pt };
    });

    var linePath = coords.map(function (c, i) {
      return (i === 0 ? 'M' : 'L') + c.x.toFixed(1) + ',' + c.y.toFixed(1);
    }).join(' ');

    var gridLines = [0, 0.25, 0.5, 0.75, 1].map(function (frac) {
      var gy = padTop + (1 - frac) * plotH;
      var val = Math.round(totalBudget * frac);
      return '' +
        '<line x1="' + padLeft + '" y1="' + gy.toFixed(1) + '" x2="' + (width - padRight) + '" y2="' + gy.toFixed(1) + '" class="svg-grid-line" />' +
        '<text x="' + (padLeft - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" class="svg-axis-text">' + val + '</text>';
    }).join('');

    var dots = coords.map(function (c, idx) {
      var valLabel = C.formatExactNumber(c.pt.remaining, 0, 2);
      var labelY = Math.max(14, c.y - 10);
      var anchor = idx === 0 ? 'start' : (idx === coords.length - 1 ? 'end' : 'middle');
      return '' +
        '<g class="svg-point">' +
          '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="4.8" class="svg-dot">' +
            '<title>' + esc(c.pt.player + ' — Remaining: ' + C.formatCR(c.pt.remaining)) + '</title>' +
          '</circle>' +
          '<text x="' + c.x.toFixed(1) + '" y="' + labelY.toFixed(1) + '" text-anchor="' + anchor + '" class="svg-data-label">' + esc(valLabel) + '</text>' +
          '<text x="' + c.x.toFixed(1) + '" y="' + (height - 10) + '" text-anchor="middle" class="svg-axis-text">' + esc(c.pt.label) + '</text>' +
        '</g>';
    }).join('');

    return '' +
      '<div class="svg-chart-wrap">' +
        '<svg viewBox="0 0 ' + width + ' ' + height + '" class="svg-chart" role="img" aria-label="Team Remaining Budget Line Chart">' +
          gridLines +
          '<path d="' + linePath + '" fill="none" stroke="#d97706" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />' +
          dots +
        '</svg>' +
      '</div>';
  }

  global.SPL = global.SPL || {};
  global.SPL.Charts = {
    renderBudgetBurnChart: renderBudgetBurnChart
  };
})(window);
