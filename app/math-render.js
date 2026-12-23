/* Offline, safe inline maths and chemistry notation for GKBS.
 * Supports a practical LaTeX subset: subscripts/superscripts, fractions,
 * square roots, common operators, Greek letters, \text/\mathrm/\ce.
 */
(function (root) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function chemicalHtml(html) {
    var out = String(html || '');
    // In conventional school notation, a bare trailing digit before +/− on a
    // monatomic ion is a charge magnitude (Cu2+ => Cu²⁺), not a formula index.
    out = out.replace(/\b(Fe|Cu|Zn|Mg|Ca|Al|Ag|Pb|Sn|Co|Ni|Mn|Cr|Ba|Sr|Li|Na|K)(\d+)([+\-])(?=[\s,.;:)\]】，。！？；：、]|$)/g, '$1<sup>$2$3</sup>');
    out = out.replace(/([A-Z][a-z]?)(\d+)/g, '$1<sub>$2</sub>');
    out = out.replace(/\^(\d*[+\-])/g, '<sup>$1</sup>');
    out = out.replace(/((?:[A-Z][a-z]?(?:<sub>\d+<\/sub>)?)+)([+\-])(?=[\s,.;:)\]】，。！？；：、]|$)/g, '$1<sup>$2</sup>');
    return out;
  }

  function plain(value, subjectId) {
    var safe = esc(value);
    return subjectId === 'chemistry' || subjectId === 'biology' ? chemicalHtml(safe) : safe;
  }

  function latex(source, subjectId, depth) {
    depth = depth || 0;
    if (depth > 10) return plain(source, subjectId);
    var text = String(source || '');
    var slots = [];

    function stash(html) {
      var key = '\uE000' + slots.length + '\uE001';
      slots.push(html);
      return key;
    }

    function nested(tag, content) {
      return '<' + tag + '>' + latex(content, subjectId, depth + 1) + '</' + tag + '>';
    }

    text = text.replace(/\\(?:mathrm|text|ce)\{((?:[^{}]|\{[^{}]*\})*)\}/g, function (_m, content) {
      return stash(latex(content, subjectId, depth + 1));
    });
    text = text.replace(/\\(?:dfrac|tfrac|frac)\{([^{}]*)\}\{([^{}]*)\}/g, function (_m, numerator, denominator) {
      return stash('<span class="math-frac"><span>' + latex(numerator, subjectId, depth + 1) + '</span><span>' + latex(denominator, subjectId, depth + 1) + '</span></span>');
    });
    text = text.replace(/\\sqrt\{([^{}]*)\}/g, function (_m, radicand) {
      return stash('<span class="math-root"><span>√</span><span>' + latex(radicand, subjectId, depth + 1) + '</span></span>');
    });
    text = text.replace(/_\{([^{}]*)\}/g, function (_m, sub) { return stash(nested('sub', sub)); });
    text = text.replace(/\^\{([^{}]*)\}/g, function (_m, sup) { return stash(nested('sup', sup)); });
    text = text.replace(/_([A-Za-z0-9])/g, function (_m, sub) { return stash('<sub>' + esc(sub) + '</sub>'); });
    text = text.replace(/\^([A-Za-z0-9+\-])/g, function (_m, sup) { return stash('<sup>' + esc(sup) + '</sup>'); });

    var symbols = {
      Delta: 'Δ', alpha: 'α', beta: 'β', gamma: 'γ', theta: 'θ', lambda: 'λ', mu: 'μ',
      sigma: 'σ', pi: 'π', omega: 'ω', Omega: 'Ω', times: '×', cdot: '·', pm: '±',
      le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', approx: '≈', infty: '∞',
      to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', degree: '°',
      sum: '∑', int: '∫', div: '÷'
    };
    text = text.replace(/\\(Delta|alpha|beta|gamma|theta|lambda|mu|sigma|pi|omega|Omega|times|cdot|pm|leq?|geq?|neq|approx|infty|leftrightarrow|rightarrow|leftarrow|to|degree|sum|int|div)\b/g, function (_m, name) {
      return symbols[name] || name;
    });
    text = text.replace(/\\(?:left|right|displaystyle|textstyle)\b/g, '');
    text = text.replace(/\\quad/g, '  ').replace(/\\qquad/g, '    ').replace(/\\[,;!]/g, ' ');
    text = text.replace(/\\%/g, '%').replace(/\\([{}])/g, '$1');
    text = text.replace(/\\([A-Za-z]+)/g, function (_m, name) { return symbols[name] || name; });
    text = text.replace(/[{}]/g, '');

    var out = plain(text, subjectId);
    slots.forEach(function (html, i) { out = out.replace('\uE000' + i + '\uE001', html); });
    return out;
  }

  function render(value, subjectId) {
    var text = String(value == null ? '' : value);
    var tokenRe = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|_{2,})/g;
    var out = '';
    var cursor = 0;
    var match;
    while ((match = tokenRe.exec(text)) !== null) {
      out += plain(text.slice(cursor, match.index), subjectId);
      var token = match[0];
      if (/^_{2,}$/.test(token)) {
        out += '<span class="blank-slot" aria-label="关键空"></span>';
      } else if (token.slice(0, 2) === '$$' && token.slice(-2) === '$$') {
        var displaySource = token.slice(2, -2);
        out += '<span class="math-inline math-display" role="math" aria-label="' + esc(displaySource) + '">' + latex(displaySource, subjectId, 0) + '</span>';
      } else if (token.slice(0, 2) === '\\[' && token.slice(-2) === '\\]') {
        var bracketSource = token.slice(2, -2);
        out += '<span class="math-inline math-display" role="math" aria-label="' + esc(bracketSource) + '">' + latex(bracketSource, subjectId, 0) + '</span>';
      } else if (token.slice(0, 2) === '\\(' && token.slice(-2) === '\\)') {
        var inlineSource = token.slice(2, -2);
        out += '<span class="math-inline" role="math" aria-label="' + esc(inlineSource) + '">' + latex(inlineSource, subjectId, 0) + '</span>';
      } else {
        var dollarSource = token.slice(1, -1);
        out += '<span class="math-inline" role="math" aria-label="' + esc(dollarSource) + '">' + latex(dollarSource, subjectId, 0) + '</span>';
      }
      cursor = tokenRe.lastIndex;
    }
    out += plain(text.slice(cursor), subjectId);
    return out;
  }

  root.GKBS_MATH = { render: render, plain: plain, chemicalHtml: chemicalHtml };
})(window);
