window.NS = window.NS || {};

(function (NS) {
  'use strict';

  NS.DEFAULT_PALETTE = '#38bdf8';

  // NetStar's 128 palette colours: 16 colour families, each in 8 tones from pale to deep.
  NS.PALETTES = [
    '#db94a0', '#de7284', '#e44e67', '#ea2a4a', '#df1637', '#c31331', '#a5132b', '#871226',
    '#dc9d93', '#e07f70', '#e7604b', '#ed4126', '#e22e12', '#c62810', '#a72410', '#892010',
    '#ddae92', '#e2996e', '#ea8348', '#f16e22', '#e65e0f', '#c9520d', '#aa470d', '#8b3c0e',
    '#ddbf92', '#e2b46e', '#eaa948', '#f19e22', '#e6900f', '#c97e0d', '#aa6b0d', '#8b590e',
    '#dccd93', '#e0ca70', '#e7c84b', '#edc626', '#e2b912', '#c6a210', '#a78910', '#897110',
    '#d0d996', '#cedc75', '#cee151', '#cde52e', '#c0da1b', '#a8bf18', '#8fa116', '#758415',
    '#b1d699', '#9fd879', '#8cdb57', '#79de35', '#69d322', '#5cb81e', '#4f9c1c', '#428019',
    '#9ad5b3', '#7bd5a1', '#5bd78f', '#3ad97c', '#27ce6d', '#22b45f', '#1f9852', '#1c7d44',
    '#9ad6ce', '#7ad6ca', '#59d9c8', '#38dcc6', '#25d0b9', '#20b6a2', '#1d9a8a', '#1b7e71',
    '#96ced9', '#75cbdc', '#51c9e1', '#2ec7e5', '#1bbada', '#18a3bf', '#168aa1', '#157184',
    '#95bdda', '#38bdf8', '#50a5e2', '#2c99e8', '#188bdc', '#1579c1', '#1568a3', '#145685',
    '#94aadb', '#7293de', '#4e7be4', '#2a63ea', '#1652df', '#1348c3', '#133fa5', '#123587',
    '#a098d7', '#8578d9', '#6755dd', '#4a33e1', '#3820d5', '#311cba', '#2b1a9e', '#261881',
    '#bd9ad6', '#b07ad6', '#a459d9', '#9738dc', '#8925d0', '#7820b6', '#661d9a', '#551b7e',
    '#d39cd3', '#d37dd3', '#d55dd5', '#d63dd6', '#ca2bca', '#b125b1', '#962296', '#7b1e7b',
    '#b0b6bf', '#9ca6b4', '#8896aa', '#75869f', '#647790', '#58687e', '#4c596c', '#404a59'
  ];

  function hexToRgb(hex) {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16)
    ];
  }

  function rgbToHsl(r, g, b) {
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var l = (max + min) / 2;
    if (max === min) {
      return [0, 0, l];
    }
    var d = max - min;
    var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    var h;
    if (max === r) {
      h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    } else if (max === g) {
      h = ((b - r) / d + 2) * 60;
    } else {
      h = ((r - g) / d + 4) * 60;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r;
    var g;
    var b;
    if (h < 60) {
      r = c; g = x; b = 0;
    } else if (h < 120) {
      r = x; g = c; b = 0;
    } else if (h < 180) {
      r = 0; g = c; b = x;
    } else if (h < 240) {
      r = 0; g = x; b = c;
    } else if (h < 300) {
      r = x; g = 0; b = c;
    } else {
      r = c; g = 0; b = x;
    }
    return [
      Math.round(Math.max(0, Math.min(1, r + m)) * 255),
      Math.round(Math.max(0, Math.min(1, g + m)) * 255),
      Math.round(Math.max(0, Math.min(1, b + m)) * 255)
    ];
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map(function (value) {
      return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
    }).join('');
  }

  function shiftLightness(hex, delta) {
    var rgb = hexToRgb(hex);
    var hsl = rgbToHsl(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    var level = Math.max(0, Math.min(1, hsl[2] + delta));
    return rgbToHex(hslToRgb(hsl[0], hsl[1], level));
  }

  NS.shiftLightness = shiftLightness;

  function channelLinear(value) {
    var v = value / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function luminance(rgb) {
    return 0.2126 * channelLinear(rgb[0]) +
      0.7152 * channelLinear(rgb[1]) +
      0.0722 * channelLinear(rgb[2]);
  }

  // Darkens the accent only as far as white text needs for about 5:1 contrast.
  function fillColour(rgb) {
    var hsl = rgbToHsl(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    var level = hsl[2];
    var candidate = hslToRgb(hsl[0], hsl[1], level);
    while (level > 0.05 && luminance(candidate) > 0.16) {
      level -= 0.01;
      candidate = hslToRgb(hsl[0], hsl[1], level);
    }
    return candidate;
  }

  NS.applyTheme = function (palette, backdrop) {
    var hex = /^#[0-9a-f]{6}$/.test(palette || '') ? palette : NS.DEFAULT_PALETTE;
    var rgb = hexToRgb(hex);
    var hsl = rgbToHsl(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    var secondary = hslToRgb(hsl[0], hsl[1], Math.max(0.2, hsl[2] - 0.18));
    var fill = fillColour(rgb);
    var root = document.documentElement.style;
    root.setProperty('--accent', hex);
    root.setProperty('--accent-rgb', rgb[0] + ', ' + rgb[1] + ', ' + rgb[2]);
    root.setProperty('--accent-fill', rgbToHex(fill));
    root.setProperty('--accent-fill-rgb', fill[0] + ', ' + fill[1] + ', ' + fill[2]);
    root.setProperty('--secondary', rgbToHex(secondary));
    root.setProperty('--secondary-rgb', secondary[0] + ', ' + secondary[1] + ', ' + secondary[2]);
    backdrop.style.background =
      'radial-gradient(circle at 86% 3%, rgba(' + rgb.join(', ') + ', 0.2) 0, transparent 360px), ' +
      'radial-gradient(circle at 4% 94%, rgba(' + secondary.join(', ') + ', 0.2) 0, transparent 300px), ' +
      '#000000';
  };
})(window.NS);
