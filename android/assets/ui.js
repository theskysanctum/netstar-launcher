(function (NS) {
  'use strict';

  var LONG_PRESS_MS = 550;
  var pressTimer = null;
  var pressStartX = 0;
  var pressStartY = 0;
  var suppressClickUntil = 0;

  function els() {
    return NS.els;
  }

  var FALLBACK_ITEMS = [
    { id: 'adapter', title: 'Adapter', package: 'com.netstar.adapt', iconKey: 'netstar-adapt', tile: 'netstar-adapt' },
    { id: 'escapes', title: 'Escapes', package: 'com.netstar.escapes', iconKey: 'escapes', tile: 'escapes' },
    { id: 'games', title: 'Games', package: 'com.netstar.games', iconKey: 'games', tile: '' },
    { id: 'rgsx', title: 'RGSX', package: 'com.netstar.rgsx', iconKey: 'rgsx', tile: '' },
    { id: 'remote', title: 'Remote', package: 'com.netstar.remote', iconKey: 'netstar-remote', tile: 'netstar-remote' }
  ];

  var EXTENSION_ICONS = {
    'netstar-adapt': {
      className: 'netstar-adapt-icon',
      svg: '<svg viewBox="0 0 24 24"><rect x="8.8" y="8.2" width="6.4" height="5.3" rx="0.8" fill="#ffffff"></rect><path d="M10.4 8.2V6.4M13.6 8.2V6.4M12 13.5V16.8" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" fill="none"></path></svg>'
    },
    'escapes': {
      className: 'escapes-icon',
      svg: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2.5" fill="none" stroke="#ffffff" stroke-width="1.8"></rect><circle cx="8.5" cy="10" r="1.5" fill="#ffffff"></circle><path d="M4.5 16.5l4.5-3.8 3.2 2.8 2.6-2 4.7 3" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>'
    },
    'games': {
      className: 'games-icon',
      svg: '<svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="10.5" rx="2.4" fill="none" stroke="#ffffff" stroke-width="1.8"></rect><path d="M8.2 10.2v4.1M6.15 12.25h4.1" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round"></path><circle cx="15.4" cy="11.1" r="1" fill="#ffffff"></circle><circle cx="17.7" cy="13.3" r="1" fill="#ffffff"></circle></svg>'
    },
    'rgsx': {
      className: 'rgsx-icon',
      svg: '<svg viewBox="0 0 24 24"><path d="M12 4v10M8.2 10.6L12 14.4l3.8-3.8M6 19h12" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path></svg>'
    },
    'netstar-remote': {
      className: 'netstar-remote-icon',
      svg: '<svg viewBox="0 0 24 24"><path d="M13.68 3.36L6.72 13.44H11.04L9.6 20.88L17.28 10.08H12.48Z" fill="#ffffff"></path></svg>'
    }
  };

  function netstarItems(api) {
    var loaded = null;
    if (api && typeof api.getExtensions === 'function') {
      try {
        var raw = api.getExtensions();
        var parsed = JSON.parse(raw || '[]');
        if (Array.isArray(parsed)) {
          loaded = parsed;
        }
      } catch (error) {
        loaded = null;
      }
    }
    if (!loaded || !loaded.length) {
      return FALLBACK_ITEMS.slice();
    }
    return loaded.filter(function (item) {
      return item && typeof item.id === 'string' && typeof item.title === 'string';
    }).map(function (item) {
      return {
        id: item.id,
        title: item.title,
        package: item.package || '',
        installed: !!item.installed,
        icon: item.icon || '',
        iconKey: item.iconKey || '',
        releaseUrl: item.releaseUrl || ''
      };
    });
  }

  function openNetStarMenu() {
    var state = NS.state;
    var api = NS.bridge();
    state.modal = 'netstar';
    var parts = buildModal('NetStar', {
      noClose: true,
      footer: [{ label: 'Close', onClick: closeModal }]
    });
    var list = document.createElement('div');
    list.className = 'app-list netstar-menu';

    netstarItems(api).forEach(function (item) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-row';
      row.setAttribute('aria-label', item.title);

      var label = document.createElement('span');
      label.className = 'app-row-label';
      label.textContent = item.title;

      row.appendChild(label);

      var iconSpec = EXTENSION_ICONS[item.iconKey || item.id] || EXTENSION_ICONS[item.id];
      if (iconSpec) {
        var icon = document.createElement('span');
        icon.className = 'app-row-icon netstar-app-icon ' + iconSpec.className;
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = iconSpec.svg;
        row.appendChild(icon);
      } else if (item.icon) {
        var img = document.createElement('img');
        img.className = 'app-row-icon';
        img.alt = '';
        img.draggable = false;
        img.src = item.icon;
        row.appendChild(img);
      } else {
        var tile = document.createElement('span');
        tile.className = 'app-row-icon netstar-letter-icon';
        tile.setAttribute('aria-hidden', 'true');
        tile.textContent = String(item.title || '?').slice(0, 1).toUpperCase();
        row.appendChild(tile);
      }

      row.addEventListener('click', function () {
        if (!api) {
          closeModal();
          return;
        }
        if (!item.installed && item.package && typeof api.installUpdate === 'function') {
          if (row.disabled) {
            return;
          }
          row.disabled = true;
          row.classList.add('is-busy');
          label.textContent = 'Opening ' + item.title + ' download…';
          setTimeout(function () {
            var result = null;
            try {
              result = parseBridgeJson(api.installUpdate(item.package), null);
            } catch (error) {
              result = null;
            }
            if (result && result.ok) {
              closeModal();
              if (api.toast) {
                api.toast(result.message || 'Your browser will download the app. Open the downloaded file to install it.');
              }
              return;
            }
            row.disabled = false;
            row.classList.remove('is-busy');
            label.textContent = item.title;
            if (api.toast) {
              api.toast((result && result.message) || 'Could not download ' + item.title + '.');
            }
          }, 40);
          return;
        }
        closeModal();
        if (typeof api.openExtension === 'function') {
          api.openExtension(item.id);
        } else if (item.tile && typeof api.openTile === 'function') {
          api.openTile(item.tile);
        }
      });
      list.appendChild(row);
    });

    parts.body.appendChild(list);
    showModal(parts);
  }

  function renderApps() {
    var state = NS.state;
    els().appList.textContent = '';
    var empty = state.pinned.length === 0;
    els().emptyHome.hidden = !empty;
    if (empty) {
      return;
    }

    var byKey = {};
    state.apps.forEach(function (app) {
      byKey[app.key] = app;
    });

    NS.sortAppKeys(state.pinned, state.apps).forEach(function (key) {
      var app = byKey[key];
      if (!app) {
        return;
      }
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-row';
      row.setAttribute('aria-label', app.label);

      var label = document.createElement('span');
      label.className = 'app-row-label';
      label.textContent = app.label;

      var icon = document.createElement('img');
      icon.className = 'app-row-icon';
      icon.alt = '';
      icon.draggable = false;
      var iconSrc = app.icon;
      if (!iconSrc) {
        var bridge = NS.bridge();
        if (bridge && typeof bridge.getAppIcon === 'function') {
          try {
            iconSrc = bridge.getAppIcon(app.key);
          } catch (error) {
            iconSrc = '';
          }
        }
      }
      if (iconSrc) {
        icon.src = iconSrc;
      }

      row.appendChild(label);
      row.appendChild(icon);
      attachAppRowEvents(row, app);
      els().appList.appendChild(row);
    });
  }

  function attachAppRowEvents(row, app) {
    row.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }
      pressStartX = event.clientX;
      pressStartY = event.clientY;
      if (pressTimer) {
        clearTimeout(pressTimer);
      }
      pressTimer = setTimeout(function () {
        pressTimer = null;
        suppressClickUntil = Date.now() + 800;
        openAppMenu(app);
      }, LONG_PRESS_MS);
    });

    row.addEventListener('pointermove', function (event) {
      if (!pressTimer) {
        return;
      }
      if (Math.abs(event.clientX - pressStartX) > 10 ||
          Math.abs(event.clientY - pressStartY) > 10) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    });

    function cancelPress() {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    }

    row.addEventListener('pointerup', cancelPress);
    row.addEventListener('pointercancel', cancelPress);
    row.addEventListener('pointerleave', cancelPress);
    row.addEventListener('contextmenu', function (event) {
      event.preventDefault();
    });
    row.addEventListener('click', function () {
      if (Date.now() < suppressClickUntil) {
        return;
      }
      var api = NS.bridge();
      if (api) {
        api.launchApp(app.key, app.label);
      }
    });
  }

  function closeModal() {
    NS.state.modal = null;
    els().modalRoot.textContent = '';
  }

  function buildModal(titleText, options) {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    var card = document.createElement('div');
    card.className = 'modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', titleText);

    var head = document.createElement('div');
    head.className = 'modal-head';

    var title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = titleText;

    var closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'modal-close';
    closeButton.setAttribute('aria-label', 'Close');
    closeButton.textContent = '\u00d7';
    closeButton.addEventListener('click', closeModal);

    head.appendChild(title);
    if (!options || !options.noClose) {
      head.appendChild(closeButton);
    }

    var body = document.createElement('div');
    body.className = 'modal-body' + (options && options.flush ? ' flush' : '');

    card.appendChild(head);
    card.appendChild(body);

    if (options && options.footer) {
      var foot = document.createElement('div');
      foot.className = 'modal-foot';
      options.footer.forEach(function (item) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-text';
        button.textContent = item.label;
        button.addEventListener('click', item.onClick);
        foot.appendChild(button);
      });
      card.appendChild(foot);
    }

    overlay.appendChild(card);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) {
        closeModal();
      }
    });

    return { overlay: overlay, card: card, body: body };
  }

  function showModal(parts) {
    els().modalRoot.textContent = '';
    els().modalRoot.appendChild(parts.overlay);
  }

  /** A full-screen window with its own top bar: Back button on the left and the title beside it. */
  function buildFullScreen(titleText) {
    var overlay = document.createElement('div');
    overlay.className = 'fullscreen-overlay';

    var card = document.createElement('div');
    card.className = 'fullscreen-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', titleText);

    var head = document.createElement('div');
    head.className = 'fullscreen-head';

    var backButton = document.createElement('button');
    backButton.type = 'button';
    backButton.className = 'fullscreen-back';
    backButton.setAttribute('aria-label', 'Back');
    backButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
    backButton.addEventListener('click', closeModal);

    var title = document.createElement('h2');
    title.className = 'fullscreen-title';
    title.textContent = titleText;

    head.appendChild(backButton);
    head.appendChild(title);

    var body = document.createElement('div');
    body.className = 'modal-body';

    card.appendChild(head);
    card.appendChild(body);
    overlay.appendChild(card);

    return { overlay: overlay, card: card, body: body };
  }

  function openAddAppsModal() {
    var state = NS.state;
    var api = NS.bridge();
    if (state.apps.length === 0) {
      if (api) {
        api.toast('No other apps to add.');
      }
      return;
    }

    state.modal = 'add';
    state.pickerChecked = new Set(state.pinned);
    var parts = buildModal('Add apps to your home screen', {
      flush: true,
      footer: [
        { label: 'Cancel', onClick: closeModal },
        { label: 'Done', onClick: applyPickerSelection }
      ]
    });

    state.apps.forEach(function (app) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'pick-row';
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', state.pickerChecked.has(app.key) ? 'true' : 'false');

      var box = document.createElement('span');
      box.className = 'checkbox';
      box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke-width="2.6" ' +
        'stroke-linecap="round" stroke-linejoin="round"></path></svg>';

      var label = document.createElement('span');
      label.className = 'pick-label';
      label.textContent = app.label;

      row.appendChild(box);
      row.appendChild(label);
      row.addEventListener('click', function () {
        if (state.pickerChecked.has(app.key)) {
          state.pickerChecked.delete(app.key);
        } else {
          state.pickerChecked.add(app.key);
        }
        row.setAttribute('aria-checked', state.pickerChecked.has(app.key) ? 'true' : 'false');
      });
      parts.body.appendChild(row);
    });

    showModal(parts);
  }

  function applyPickerSelection() {
    var state = NS.state;
    var api = NS.bridge();
    var chosen = state.pickerChecked;
    var next = state.pinned.filter(function (key) {
      return chosen.has(key);
    });
    state.apps.forEach(function (app) {
      if (chosen.has(app.key) && next.indexOf(app.key) === -1) {
        next.push(app.key);
      }
    });
    next = NS.sortAppKeys(next, state.apps);
    state.pinned = next;
    if (api) {
      api.setPinned(next.join('\n'));
    }
    closeModal();
    renderApps();
  }

  function addMenuItem(parent, text, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item';
    button.textContent = text;
    button.addEventListener('click', onClick);
    parent.appendChild(button);
  }

  function openAppMenu(app) {
    var state = NS.state;
    state.modal = 'menu';
    var parts = buildModal(app.label, {
      footer: [{ label: 'Cancel', onClick: closeModal }]
    });

    var sub = document.createElement('div');
    sub.className = 'menu-app';
    sub.textContent = app.package;
    parts.body.appendChild(sub);

    addMenuItem(parts.body, 'Remove from home', function () {
      state.pinned = NS.sortAppKeys(state.pinned.filter(function (key) {
        return key !== app.key;
      }), state.apps);
      var api = NS.bridge();
      if (api) {
        api.setPinned(state.pinned.join('\n'));
      }
      closeModal();
      renderApps();
    });

    addMenuItem(parts.body, 'App info', function () {
      var api = NS.bridge();
      if (api) {
        api.appInfo(app.package, app.label);
      }
      closeModal();
    });

    if (!app.system) {
      addMenuItem(parts.body, 'Uninstall', function () {
        var api = NS.bridge();
        if (api) {
          api.uninstall(app.package, app.label);
        }
        closeModal();
      });
    }

    showModal(parts);
  }

  function parseBridgeJson(raw, fallback) {
    try {
      var value = JSON.parse(raw || '');
      if (value && typeof value === 'object') {
        return value;
      }
    } catch (error) {
      // Fall through to the fallback.
    }
    return fallback;
  }

  function addSettingsAction(parent, label, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-action';
    button.textContent = label;
    button.addEventListener('click', onClick);
    parent.appendChild(button);
    return button;
  }

  function settingsSwitchRow(titleText, hintText, checked, onClick) {
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'settings-row';
    row.setAttribute('role', 'switch');
    row.setAttribute('aria-checked', checked ? 'true' : 'false');

    var text = document.createElement('span');
    text.className = 'settings-text';
    var title = document.createElement('span');
    title.className = 'settings-title';
    title.textContent = titleText;
    var hint = document.createElement('span');
    hint.className = 'settings-hint';
    hint.textContent = hintText;
    text.appendChild(title);
    text.appendChild(hint);

    var toggle = document.createElement('span');
    toggle.className = 'switch';
    toggle.setAttribute('aria-hidden', 'true');

    row.appendChild(text);
    row.appendChild(toggle);
    row.addEventListener('click', onClick);
    return row;
  }

  function addSettingsUpdates(parts, api) {
    var section = document.createElement('div');
    section.className = 'settings-section';
    section.textContent = 'UPDATES';
    parts.body.appendChild(section);

    if (!api || typeof api.checkUpdates !== 'function' || typeof api.installUpdate !== 'function') {
      var unavailable = document.createElement('div');
      unavailable.className = 'settings-note';
      unavailable.textContent = 'Updates are available in the NetStar Launcher Android app.';
      parts.body.appendChild(unavailable);
      return;
    }

    var list = document.createElement('div');
    list.className = 'update-list';
    parts.body.appendChild(list);

    var note = document.createElement('div');
    note.className = 'settings-note';
    note.textContent = 'Checking for updates…';
    parts.body.appendChild(note);

    var actions = document.createElement('div');
    actions.className = 'update-actions';
    parts.body.appendChild(actions);

    var checkButton = document.createElement('button');
    checkButton.type = 'button';
    checkButton.className = 'settings-action update-action';
    checkButton.textContent = 'Check for updates';
    actions.appendChild(checkButton);

    var allButton = document.createElement('button');
    allButton.type = 'button';
    allButton.className = 'settings-action update-action';
    allButton.textContent = 'Update all';
    allButton.disabled = true;
    actions.appendChild(allButton);

    var loading = false;

    function runUpdate(packageName, button, fromAll) {
      if (!packageName) {
        return;
      }
      if (button) {
        if (!button.dataset.label) {
          button.dataset.label = button.textContent;
        }
        button.disabled = true;
        button.textContent = 'Downloading…';
      }
      note.textContent = 'Opening download…';
      setTimeout(function () {
        var result = null;
        try {
          result = parseBridgeJson(api.installUpdate(packageName), null);
        } catch (error) {
          result = null;
        }
        if (result && result.ok) {
          note.textContent = fromAll
            ? 'Install the update from your browser, then tap Update all for the next one.'
            : (result.message || 'Your browser will download the update. Open the downloaded file to install it.');
          if (api.toast) {
            api.toast(result.message || 'Your browser will download the update.');
          }
          return;
        }
        note.textContent = (result && result.message) || 'Could not open the update download.';
        if (button) {
          button.disabled = false;
          button.textContent = button.dataset.label || 'Update';
        }
      }, 40);
    }

    function render(response) {
      list.textContent = '';
      allButton.disabled = true;
      if (!response || !response.ok) {
        note.textContent = (response && response.message) || 'Could not check for updates.';
        return;
      }
      var updates = Array.isArray(response.updates) ? response.updates : [];
      if (!updates.length) {
        note.textContent = 'No NetStar apps found to update.';
        return;
      }
      var available = 0;
      var failed = 0;
      var replace = 0;
      updates.forEach(function (update) {
        if (!update || !update.title) {
          return;
        }
        var row = document.createElement('div');
        row.className = 'update-row';

        var text = document.createElement('div');
        text.className = 'update-text';
        var title = document.createElement('span');
        title.className = 'update-title';
        title.textContent = update.title;
        var hint = document.createElement('span');
        hint.className = 'update-hint';
        var installed = update.installedVersion ? 'Installed ' + update.installedVersion : '';
        if (update.available) {
          available++;
          if (!update.installed) {
            hint.textContent = 'Not installed'
              + (update.availableVersion ? ' · ' + update.availableVersion : '');
          } else {
            hint.textContent = installed + '\u2003→\u2003' + (update.availableVersion || 'new version');
          }
        } else if (update.status === 'replace') {
          replace++;
          hint.textContent = (installed ? installed + ' · ' : '')
            + (update.message || 'The new release uses a new app package.');
        } else if (update.status === 'error' || update.status === 'no-source') {
          if (update.status === 'error') {
            failed++;
          }
          hint.textContent = (installed ? installed + ' · ' : '') + (update.message || 'No update source');
        } else {
          hint.textContent = update.installed
            ? (installed ? installed + ' · ' : '') + 'Up to date'
            : 'Not installed';
        }
        text.appendChild(title);
        text.appendChild(hint);
        row.appendChild(text);

        if (update.available && update.package) {
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'update-button';
          button.textContent = update.installed ? 'Update' : 'Install';
          button.setAttribute('aria-label', (update.installed ? 'Update ' : 'Install ') + update.title);
          button.addEventListener('click', function () {
            runUpdate(update.package, button, false);
          });
          button.clickAll = function () {
            if (!button.disabled) {
              runUpdate(update.package, button, true);
            }
          };
          row.appendChild(button);
        } else if (update.status === 'replace' && update.package
            && typeof api.uninstall === 'function') {
          var remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'update-button update-remove';
          remove.textContent = 'Uninstall old';
          remove.setAttribute('aria-label', 'Uninstall old ' + update.title);
          remove.addEventListener('click', function () {
            note.textContent = 'Uninstall the old app in Android, then tap Install here.';
            api.uninstall(update.package, update.title);
          });
          row.appendChild(remove);
        }
        list.appendChild(row);
      });
      allButton.disabled = available === 0;
      if (available === 0) {
        if (failed > 0) {
          note.textContent = 'Could not check some apps. Check your connection and try again.';
        } else if (replace > 0) {
          note.textContent = 'An old app needs a fresh install. Uninstall it, then tap Install here.';
        } else {
          note.textContent = 'All NetStar apps are up to date.';
        }
      } else {
        note.textContent = available === 1
          ? '1 update is ready. The download opens in your browser.'
          : available + ' updates are ready. Each download opens in your browser.';
        if (replace > 0) {
          note.textContent += ' An old app also needs a fresh install.';
        }
      }
    }

    function load(force) {
      if (loading) {
        return;
      }
      loading = true;
      checkButton.disabled = true;
      allButton.disabled = true;
      note.textContent = 'Checking for updates…';
      setTimeout(function () {
        var response = null;
        try {
          response = parseBridgeJson(api.checkUpdates(!!force), null);
        } catch (error) {
          response = null;
        }
        loading = false;
        checkButton.disabled = false;
        if (!response) {
          note.textContent = 'Could not check for updates. Check your connection and try again.';
          return;
        }
        render(response);
      }, 40);
    }

    checkButton.addEventListener('click', function () {
      load(true);
    });
    allButton.addEventListener('click', function () {
      var first = list.querySelector('.update-button:not(.update-remove)');
      if (!first) {
        allButton.disabled = true;
        return;
      }
      if (typeof first.clickAll === 'function') {
        first.clickAll();
      } else {
        first.click();
      }
    });
    load(false);
  }

  function addSettingsTheme(parts) {
    var state = NS.state;
    var section = document.createElement('div');
    section.className = 'settings-section';
    section.textContent = 'THEME COLOUR';
    parts.body.appendChild(section);

    var grid = document.createElement('div');
    grid.id = 'settingsThemeGrid';
    grid.className = 'swatch-grid';

    NS.PALETTES.forEach(function (hex) {
      var swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch' + (hex === state.palette ? ' selected' : '');
      swatch.setAttribute('aria-label', 'Theme colour ' + hex);
      swatch.style.background = 'linear-gradient(135deg, ' +
        NS.shiftLightness(hex, 0.17) + ' 0%, ' + hex + ' 52%, ' +
        NS.shiftLightness(hex, -0.16) + ' 100%)';
      swatch.addEventListener('click', function () {
        var api = NS.bridge();
        if (api) {
          api.setPalette(hex);
        }
        state.palette = hex;
        NS.applyTheme(hex, els().backdrop);
        var selected = grid.querySelector('.swatch.selected');
        if (selected) {
          selected.classList.remove('selected');
        }
        swatch.classList.add('selected');
      });
      grid.appendChild(swatch);
    });

    parts.body.appendChild(grid);
  }

  function openSettingsModal() {
    var state = NS.state;
    var api = NS.bridge();
    var enabled = false;
    if (api) {
      try {
        enabled = !!api.notificationsEnabled();
      } catch (error) {
        enabled = false;
      }
    }

    state.modal = 'settings';
    var parts = buildFullScreen('Settings');
    addSettingsUpdates(parts, api);
    addSettingsTheme(parts);

    var section = document.createElement('div');
    section.className = 'settings-section';
    section.textContent = 'NOTIFICATIONS';
    parts.body.appendChild(section);

    parts.body.appendChild(settingsSwitchRow(
      'Allow notifications',
      'Let NetStar show notifications pushed to this home screen.',
      enabled,
      function () {
        if (!api) {
          return;
        }
        if (enabled) {
          api.openNotificationSettings();
        } else {
          api.requestNotificationPermission();
        }
      }
    ));

    var note = document.createElement('div');
    note.className = 'settings-note';
    note.textContent = enabled
      ? 'Notifications are on. Tap the switch to change them in Android settings.'
      : 'Turn this on to allow notifications from NetStar and its apps.';
    parts.body.appendChild(note);

    var test = document.createElement('button');
    test.type = 'button';
    test.className = 'settings-action';
    test.textContent = 'Send test notification';
    test.addEventListener('click', function () {
      if (!api) {
        return;
      }
      if (!enabled) {
        api.toast('Turn on notifications first.');
        return;
      }
      api.sendTestNotification();
    });
    parts.body.appendChild(test);

    // Send this phone's notifications to a paired NetStar Launcher on Windows, joined the same way
    // NetStar Remote joins it: search the Wi-Fi, tap a computer, no code to type.
    var relaySection = document.createElement('div');
    relaySection.className = 'settings-section';
    relaySection.textContent = 'SEND TO WINDOWS';
    parts.body.appendChild(relaySection);

    var relay = { paired: false, address: '', host: '', deviceName: '', notificationAccess: false };
    if (api && typeof api.relayStatus === 'function') {
      try {
        var savedRelay = parseBridgeJson(api.relayStatus(), null);
        if (savedRelay) {
          relay = savedRelay;
        }
      } catch (error) {
        // Keep the unpaired defaults.
      }
    }
    var access = false;
    if (api && typeof api.relayNotificationsEnabled === 'function') {
      try {
        access = !!api.relayNotificationsEnabled();
      } catch (error) {
        access = false;
      }
    }

    parts.body.appendChild(settingsSwitchRow(
      'Allow notification access',
      'Let NetStar send notifications from this phone to your Windows computer.',
      access,
      function () {
        if (api && typeof api.openRelayNotificationSettings === 'function') {
          api.openRelayNotificationSettings();
        }
      }
    ));

    var accessNote = document.createElement('div');
    accessNote.className = 'settings-note';
    accessNote.textContent = access
      ? 'Notification access is on. Phone notifications go to the computer.'
      : 'Turn this on so NetStar can read phone notifications and send them to Windows.';
    parts.body.appendChild(accessNote);

    if (!api || typeof api.findComputers !== 'function' || typeof api.connectComputer !== 'function') {
      var unavailable = document.createElement('div');
      unavailable.className = 'settings-note';
      unavailable.textContent = 'Connecting to Windows is available in the NetStar Launcher Android app.';
      parts.body.appendChild(unavailable);
      showModal(parts);
      return;
    }

    if (relay.paired) {
      var connectedNote = document.createElement('div');
      connectedNote.className = 'settings-note';
      connectedNote.textContent = 'Connected to ' + (relay.host || relay.address) +
        '. Phone notifications go to NetStar Launcher on Windows.';
      parts.body.appendChild(connectedNote);

      var testWindows = addSettingsAction(parts.body, 'Send test notification to Windows', function () {
        if (typeof api.sendTestRelay !== 'function') {
          return;
        }
        testWindows.disabled = true;
        testWindows.textContent = 'Sending…';
        setTimeout(function () {
          var result = { ok: false, error: 'Could not send the test.' };
          try {
            var parsed = parseBridgeJson(api.sendTestRelay(), null);
            if (parsed) {
              result = parsed;
            }
          } catch (error) {
            // Keep the friendly error above.
          }
          testWindows.disabled = false;
          testWindows.textContent = 'Send test notification to Windows';
          if (result.ok) {
            api.toast('Test sent to ' + (relay.host || relay.address) + '.');
          } else {
            api.toast(result.error || 'Could not send the test.');
          }
        }, 40);
      });

      addSettingsAction(parts.body, 'Forget this computer', function () {
        try {
          if (typeof api.forgetComputer === 'function') {
            api.forgetComputer();
          }
        } catch (error) {
          // The settings screen below still shows the saved pair until it is forgotten.
        }
        api.toast('Forgot ' + (relay.host || relay.address) + '.');
        openSettingsModal();
      });
    } else {
      var relayNote = document.createElement('div');
      relayNote.className = 'settings-note';
      relayNote.textContent = 'Connect to NetStar Launcher on Windows to send phone notifications there. Both devices must be on the same Wi-Fi.';
      parts.body.appendChild(relayNote);

      var computerList = document.createElement('div');
      parts.body.appendChild(computerList);

      var searchNote = document.createElement('div');
      searchNote.className = 'settings-note';
      searchNote.hidden = true;
      parts.body.appendChild(searchNote);

      var search = addSettingsAction(parts.body, 'Search for computers', function () {
        search.disabled = true;
        search.textContent = 'Searching the Wi-Fi…';
        searchNote.hidden = false;
        searchNote.textContent = 'Searching the Wi-Fi…';
        computerList.textContent = '';
        setTimeout(function () {
          var found = [];
          try {
            var parsed = JSON.parse(api.findComputers() || '[]');
            if (Array.isArray(parsed)) {
              found = parsed;
            }
          } catch (error) {
            found = [];
          }
          search.disabled = false;
          search.textContent = 'Search for computers';
          if (!found.length) {
            searchNote.textContent = 'No computer answered. Keep this phone on the same Wi-Fi as NetStar Launcher on Windows.';
            return;
          }
          searchNote.hidden = true;
          found.forEach(function (entry) {
            if (!entry || !entry.address) {
              return;
            }
            var name = entry.name || entry.address;
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'settings-row settings-link';

            var rowText = document.createElement('span');
            rowText.className = 'settings-text';
            var rowTitle = document.createElement('span');
            rowTitle.className = 'settings-title';
            rowTitle.textContent = name;
            var rowHint = document.createElement('span');
            rowHint.className = 'settings-hint';
            rowHint.textContent = entry.address;
            rowText.appendChild(rowTitle);
            rowText.appendChild(rowHint);
            row.appendChild(rowText);

            row.addEventListener('click', function () {
              row.disabled = true;
              searchNote.hidden = false;
              searchNote.textContent = 'Connecting to ' + name + '…';
              setTimeout(function () {
                var result = { ok: false, error: 'Could not connect to that computer.' };
                try {
                  var parsed = parseBridgeJson(api.connectComputer(entry.address), null);
                  if (parsed) {
                    result = parsed;
                  }
                } catch (error) {
                  // Keep the friendly error above.
                }
                if (result.ok) {
                  api.toast('Connected to ' + (result.host || name) + '.');
                  openSettingsModal();
                } else {
                  row.disabled = false;
                  searchNote.textContent = result.error || 'Could not connect to that computer.';
                }
              }, 40);
            });
            computerList.appendChild(row);
          });
        }, 40);
      });

      // When the Wi-Fi search finds nothing, the address shown on Windows can be typed instead.
      var manualNote = document.createElement('div');
      manualNote.className = 'settings-note';
      manualNote.textContent = 'If the search finds no computer, type its address. Open NetStar Launcher on Windows and read the address in Settings → Devices. Example: 192.168.4.24';
      parts.body.appendChild(manualNote);

      var addressInput = document.createElement('input');
      addressInput.type = 'text';
      addressInput.className = 'settings-input';
      addressInput.placeholder = '192.168.4.24';
      addressInput.setAttribute('inputmode', 'url');
      addressInput.setAttribute('autocapitalize', 'off');
      addressInput.setAttribute('autocomplete', 'off');
      addressInput.setAttribute('autocorrect', 'off');
      addressInput.setAttribute('spellcheck', 'false');
      addressInput.setAttribute('aria-label', 'Computer address');
      parts.body.appendChild(addressInput);

      var addressNote = document.createElement('div');
      addressNote.className = 'settings-note';
      addressNote.hidden = true;
      parts.body.appendChild(addressNote);

      var connectByAddress = addSettingsAction(parts.body, 'Connect to this address', function () {
        var typed = String(addressInput.value || '').trim();
        if (!typed) {
          addressNote.hidden = false;
          addressNote.textContent = 'Type the computer address first.';
          return;
        }
        addressInput.blur();
        connectByAddress.disabled = true;
        connectByAddress.textContent = 'Connecting…';
        addressNote.hidden = false;
        addressNote.textContent = 'Connecting to ' + typed + '…';
        setTimeout(function () {
          var result = { ok: false, error: 'Could not connect to that computer.' };
          try {
            var parsed = parseBridgeJson(api.connectComputer(typed), null);
            if (parsed) {
              result = parsed;
            }
          } catch (error) {
            // Keep the friendly error above.
          }
          if (result.ok) {
            api.toast('Connected to ' + (result.host || typed) + '.');
            openSettingsModal();
          } else {
            connectByAddress.disabled = false;
            connectByAddress.textContent = 'Connect to this address';
            addressNote.textContent = result.error || 'Could not connect to that computer.';
          }
        }, 40);
      });

      addressInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          connectByAddress.click();
        }
      });
    }

    showModal(parts);
  }

  function bindStatic() {
    els().netstarButton.addEventListener('click', openNetStarMenu);
    els().settingsButton.addEventListener('click', openSettingsModal);
    els().addAppsButton.addEventListener('click', openAddAppsModal);
    els().emptyHome.addEventListener('click', openAddAppsModal);
  }

  NS.renderApps = renderApps;
  NS.closeModal = closeModal;
  NS.openSettingsModal = openSettingsModal;
  NS.bindStatic = bindStatic;
})(window.NS);
