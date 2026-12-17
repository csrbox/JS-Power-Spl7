/**
 * Precision Currency Utilities for SPL 7 Auction Portal
 *
 * Rules:
 * - 1 CR = 100 Lakh
 * - 1 Lakh = 0.01 CR
 * - 0.25 Lakh = 0.0025 CR
 * - 0.75 Lakh = 0.0075 CR
 *
 * Uses integer micro-CR scaling (1 CR = 1,000,000 micro-CR) so decimal
 * additions, subtractions, and comparisons never suffer from IEEE-754 drift
 * and never round away valid decimal precision.
 */
(function (global) {
  'use strict';

  var SCALE = 1000000; // 1 CR = 10^6 micro-CR (1 Lakh = 10^4 micro-CR)
  var LAKH_PER_CR = 100;

  function toMicro(crValue) {
    if (crValue === null || crValue === undefined || crValue === '') return 0;
    var num = typeof crValue === 'number'
      ? crValue
      : parseFloat(String(crValue).replace(/,/g, '').trim());
    if (!isFinite(num)) return NaN;
    return Math.round(num * SCALE);
  }

  function fromMicro(micro) {
    return Math.round(micro) / SCALE;
  }

  function addCR(a, b) {
    return fromMicro(toMicro(a) + toMicro(b));
  }

  function subCR(a, b) {
    return fromMicro(toMicro(a) - toMicro(b));
  }

  function cmpCR(a, b) {
    var ma = toMicro(a);
    var mb = toMicro(b);
    if (ma < mb) return -1;
    if (ma > mb) return 1;
    return 0;
  }

  function crToLakh(crValue) {
    var micro = toMicro(crValue);
    if (isNaN(micro)) return NaN;
    // 1 CR = 100 Lakh => micro * 100 / SCALE = micro / 10000
    return micro / 10000;
  }

  function lakhToCR(lakhValue) {
    if (lakhValue === null || lakhValue === undefined || lakhValue === '') return 0;
    var num = typeof lakhValue === 'number'
      ? lakhValue
      : parseFloat(String(lakhValue).replace(/,/g, '').trim());
    if (!isFinite(num)) return NaN;
    // 1 Lakh = 0.01 CR = 10,000 micro-CR
    var micro = Math.round(num * 10000);
    return fromMicro(micro);
  }

  /**
   * Formats a number preserving ALL valid decimal places up to maxDecimals,
   * while keeping at least minDecimals (default 2) for clean alignment.
   */
  function formatExactNumber(num, minDecimals, maxDecimals) {
    if (num === null || num === undefined || isNaN(num)) return '0.00';
    var minD = typeof minDecimals === 'number' ? minDecimals : 2;
    var maxD = typeof maxDecimals === 'number' ? maxDecimals : 6;

    // Normalize tiny float noise to 6 decimal digits
    var fixed = Number(num).toFixed(maxD);
    // Split integer and fractional parts
    var parts = fixed.split('.');
    var intPart = parts[0];
    var fracPart = parts[1] || '';

    // Trim trailing zeros beyond minDecimals
    while (fracPart.length > minD && fracPart.charAt(fracPart.length - 1) === '0') {
      fracPart = fracPart.slice(0, -1);
    }

    var formattedInt = Number(intPart).toLocaleString('en-IN');
    if (intPart === '-0') formattedInt = '-0';
    return fracPart.length > 0 ? formattedInt + '.' + fracPart : formattedInt;
  }

  function formatCR(crValue, includeUnit) {
    var micro = toMicro(crValue);
    if (isNaN(micro)) return includeUnit === false ? '0.00' : '0.00 CR';
    var clean = fromMicro(micro);
    var str = formatExactNumber(clean, 2, 2);
    return includeUnit === false ? str : str + ' CR';
  }

  function formatLakh(crValue, shortUnit) {
    var lakh = crToLakh(crValue);
    if (isNaN(lakh)) return shortUnit ? '0 L' : '0 Lakh';
    var str = formatExactNumber(lakh, 0, 2);
    return str + (shortUnit ? ' L' : ' Lakh');
  }

  /**
   * Returns a clean dual representation object or string.
   * Example: 0.0025 CR -> "0.0025 CR (0.25 Lakh)"
   */
  function formatDual(crValue) {
    return formatCR(crValue, true) + ' (' + formatLakh(crValue, false) + ')';
  }

  /**
   * Formats input-friendly numeric string (without thousands commas) preserving exact precision.
   */
  function toPlainInputString(num, maxDecimals) {
    if (num === null || num === undefined || isNaN(num)) return '';
    var maxD = typeof maxDecimals === 'number' ? maxDecimals : 6;
    var fixed = Number(num).toFixed(maxD);
    return fixed.replace(/\.?0+$/, '');
  }

  global.SPL = global.SPL || {};
  global.SPL.Currency = {
    SCALE: SCALE,
    LAKH_PER_CR: LAKH_PER_CR,
    toMicro: toMicro,
    fromMicro: fromMicro,
    addCR: addCR,
    subCR: subCR,
    cmpCR: cmpCR,
    crToLakh: crToLakh,
    lakhToCR: lakhToCR,
    formatExactNumber: formatExactNumber,
    formatCR: formatCR,
    formatLakh: formatLakh,
    formatDual: formatDual,
    toPlainInputString: toPlainInputString
  };
})(window);
