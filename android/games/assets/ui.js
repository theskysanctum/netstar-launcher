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

  function bridge() {
    return NS.bridge();
  }

  function parseJson(raw, fallback) {
    try {
      var parsed = JSON.parse(raw || '');
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch (error) {
      // Use the fallback below.
    }
    return fallback;
  }

  function makeSection(parent, title) {
    var section = document.createElement('div');
    section.className = 'settings-section';
    section.textContent = title;
    parent.appendChild(section);
    return section;
  }

  function makeNote(parent, text) {
    var note = document.createElement('div');
    note.className = 'settings-note';
    note.textContent = text || '';
    parent.appendChild(note);
    return note;
  }

  function makeAction(parent, label, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-action';
    button.textContent = label;
    button.addEventListener('click', onClick);
    parent.appendChild(button);
    return button;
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
    head.appendChild(closeButton);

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

  function showModal(parts) {
    els().modalRoot.textContent = '';
    els().modalRoot.appendChild(parts.overlay);
  }

  function closeModal() {
    NS.state.modal = null;
    NS._artNote = null;
    els().modalRoot.textContent = '';
  }

  function updateHeader() {
    var state = NS.state;
    var inGames = state.view === 'games';
    els().platformView.hidden = inGames;
    els().gamesView.hidden = !inGames;
    els().backButton.hidden = !inGames;
    els().addAndroidGamesButton.hidden = !(inGames && state.platformId === 'android');
    if (inGames) {
      els().screenTitle.textContent = state.platformName || 'Games';
      els().screenSub.textContent = state.games.length + (state.games.length === 1 ? ' game' : ' games');
      els().gamesPlatformLabel.textContent = String(state.platformName || '').toUpperCase();
    } else {
      els().screenTitle.textContent = 'Games';
      var total = 0;
      state.platforms.forEach(function (platform) {
        total += Number(platform.count || 0);
      });
      els().screenSub.textContent = total === 0 ? 'No games yet'
        : total + (total === 1 ? ' game across ' : ' games across ') +
          state.platforms.length + (state.platforms.length === 1 ? ' platform' : ' platforms');
    }
  }

  function renderPlatforms() {
    var state = NS.state;
    var list = els().platformList;
    list.textContent = '';
    var total = 0;

    (state.platforms || []).forEach(function (platform) {
      total += Number(platform.count || 0);
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-row platform-row';
      row.setAttribute('aria-label', platform.name);

      var label = document.createElement('span');
      label.className = 'app-row-label';
      label.textContent = platform.name;

      var count = document.createElement('span');
      count.className = 'platform-count';
      count.textContent = String(platform.count || 0);

      row.appendChild(label);
      row.appendChild(count);
      row.addEventListener('click', function () {
        NS.openPlatform(platform.id, platform.name);
      });
      list.appendChild(row);
    });

    els().emptyGames.hidden = total > 0;
    updateHeader();
  }

  function letterTile(title) {
    var tile = document.createElement('span');
    tile.className = 'game-art fallback';
    tile.setAttribute('aria-hidden', 'true');
    tile.textContent = String(title || '?').trim().charAt(0).toUpperCase() || '?';
    return tile;
  }

  function gameArtNode(game) {
    var api = bridge();
    var art = '';
    if (api && typeof api.getGameArt === 'function') {
      try {
        art = api.getGameArt(game.id) || '';
      } catch (error) {
        art = '';
      }
    }
    if (art) {
      var cover = document.createElement('img');
      cover.className = 'game-art';
      cover.alt = '';
      cover.draggable = false;
      cover.src = art;
      return cover;
    }
    if (game.kind === 'android') {
      var icon = '';
      if (api && typeof api.getGameIcon === 'function') {
        try {
          icon = api.getGameIcon(game.id) || '';
        } catch (error) {
          icon = '';
        }
      }
      if (icon) {
        var appIcon = document.createElement('img');
        appIcon.className = 'game-art app-icon';
        appIcon.alt = '';
        appIcon.draggable = false;
        appIcon.src = icon;
        return appIcon;
      }
    }
    return letterTile(game.title);
  }

  function launchGame(game, mode) {
    var api = bridge();
    if (!api || typeof api.launchGame !== 'function') {
      return;
    }
    var result = parseJson(api.launchGame(game.id, mode || 'default'), null);
    if (!result) {
      result = { ok: false, error: 'Could not open that game.' };
    }
    if (!result.ok) {
      showLaunchError(game, result);
    }
  }

  function showLaunchError(game, result) {
    NS.state.modal = 'launch-error';
    var parts = buildModal(game.title, {
      footer: [
        { label: 'Cancel', onClick: closeModal }
      ]
    });
    var note = document.createElement('div');
    note.className = 'launch-note';
    note.textContent = result.error || 'Could not open that game.';
    parts.body.appendChild(note);

    if (result.canOpenWith) {
      var openWith = document.createElement('button');
      openWith.type = 'button';
      openWith.className = 'menu-item';
      openWith.textContent = 'Open with';
      openWith.addEventListener('click', function () {
        closeModal();
        setTimeout(function () {
          launchGame(game, 'openwith');
        }, 50);
      });
      parts.body.appendChild(openWith);
    }

    var settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'menu-item';
    settings.textContent = 'Settings';
    settings.addEventListener('click', function () {
      closeModal();
      openSettingsModal();
    });
    parts.body.appendChild(settings);
    showModal(parts);
  }

  function removeGameApp(game) {
    var api = bridge();
    if (!api) {
      return;
    }
    var saved = parseJson(api.getGameApps(), []);
    if (!Array.isArray(saved)) {
      saved = [];
    }
    var next = saved.filter(function (key) {
      return key !== game.key;
    });
    api.setGameApps(next.join('\n'));
    closeModal();
    NS.refreshPlatforms();
    if (NS.state.view === 'games') {
      NS.refreshGames();
    }
    api.toast('Removed ' + game.title + ' from Games.');
  }

  function openGameMenu(game) {
    NS.state.modal = 'menu';
    var api = bridge();
    var parts = buildModal(game.title, {
      footer: [{ label: 'Cancel', onClick: closeModal }]
    });

    var sub = document.createElement('div');
    sub.className = 'menu-app';
    sub.textContent = game.package || '';
    parts.body.appendChild(sub);

    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'menu-item';
    remove.textContent = 'Remove from games';
    remove.addEventListener('click', function () {
      removeGameApp(game);
    });
    parts.body.appendChild(remove);

    var info = document.createElement('button');
    info.type = 'button';
    info.className = 'menu-item';
    info.textContent = 'App info';
    info.addEventListener('click', function () {
      if (api) {
        api.appInfo(game.package, game.title);
      }
      closeModal();
    });
    parts.body.appendChild(info);

    if (!game.system) {
      var uninstall = document.createElement('button');
      uninstall.type = 'button';
      uninstall.className = 'menu-item';
      uninstall.textContent = 'Uninstall';
      uninstall.addEventListener('click', function () {
        if (api) {
          api.uninstall(game.package, game.title);
        }
        closeModal();
      });
      parts.body.appendChild(uninstall);
    }
    showModal(parts);
  }

  function attachGameRowEvents(row, game) {
    row.addEventListener('pointerdown', function (event) {
      if (game.kind !== 'android') {
        return;
      }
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
        openGameMenu(game);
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
      launchGame(game, 'default');
    });
  }

  function renderGames() {
    var state = NS.state;
    var list = els().gameList;
    list.textContent = '';
    var games = state.games || [];
    els().emptyPlatform.hidden = games.length > 0;
    els().emptyPlatformActions.textContent = '';

    if (games.length === 0) {
      if (state.platformId === 'android') {
        els().emptyPlatformHint.textContent = 'Add installed Android game apps to see them here.';
        var add = document.createElement('button');
        add.type = 'button';
        add.className = 'settings-action empty-action';
        add.textContent = 'Add Android games';
        add.addEventListener('click', openAndroidGamesPicker);
        els().emptyPlatformActions.appendChild(add);
      } else {
        els().emptyPlatformHint.textContent = 'Add ROM files for this platform and refresh the folder.';
      }
      updateHeader();
      return;
    }

    games.forEach(function (game) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-row game-row';
      row.setAttribute('aria-label', game.title);

      var label = document.createElement('span');
      label.className = 'app-row-label';
      label.textContent = game.title;

      row.appendChild(label);
      row.appendChild(gameArtNode(game));
      attachGameRowEvents(row, game);
      list.appendChild(row);
    });
    updateHeader();
  }

  function openAndroidGamesPicker() {
    var api = bridge();
    if (!api) {
      return;
    }
    var state = NS.state;
    var choices = parseJson(api.getAndroidGameChoices(), []);
    if (!Array.isArray(choices)) {
      choices = [];
    }
    var selected = parseJson(api.getGameApps(), []);
    if (!Array.isArray(selected)) {
      selected = [];
    }
    state.modal = 'add-games';
    state.pickerChecked = new Set(selected);
    state.pickerShowAll = false;
    var parts = buildModal('Add Android games', {
      flush: true,
      footer: [
        { label: 'Cancel', onClick: closeModal },
        { label: 'Done', onClick: applyGamePicker }
      ]
    });

    function addNote(text) {
      var note = document.createElement('div');
      note.className = 'settings-note';
      note.textContent = text;
      parts.body.appendChild(note);
    }

    function renderChoices() {
      parts.body.textContent = '';
      var games = choices.filter(function (choice) {
        return choice && choice.game;
      });
      var others = choices.filter(function (choice) {
        return choice && !choice.game;
      });
      var showingAll = !!state.pickerShowAll;
      var shown = showingAll ? games.concat(others) : games;

      if (choices.length === 0) {
        addNote('No installed apps found on this phone.');
        return;
      }
      if (!showingAll && games.length === 0) {
        addNote('No installed game apps found on this phone.');
      } else if (showingAll) {
        addNote('Showing all installed apps.');
      }

      if (others.length > 0 || showingAll) {
        var toggleRow = document.createElement('div');
        toggleRow.className = 'pick-toggle-row';
        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'settings-inline-link';
        toggle.textContent = showingAll ? 'Show games only' : 'Show all apps';
        toggle.addEventListener('click', function () {
          state.pickerShowAll = !showingAll;
          renderChoices();
        });
        toggleRow.appendChild(toggle);
        parts.body.appendChild(toggleRow);
      }

      shown.forEach(function (choice) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'pick-row';
        row.setAttribute('role', 'checkbox');
        row.setAttribute('aria-checked', state.pickerChecked.has(choice.key) ? 'true' : 'false');

        var box = document.createElement('span');
        box.className = 'checkbox';
        box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
          '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke-width="2.6" ' +
          'stroke-linecap="round" stroke-linejoin="round"></path></svg>';

        row.appendChild(box);

        var iconSrc = '';
        if (typeof api.getGameIcon === 'function') {
          try {
            iconSrc = api.getGameIcon(choice.key) || '';
          } catch (error) {
            iconSrc = '';
          }
        }
        if (iconSrc) {
          var icon = document.createElement('img');
          icon.className = 'pick-icon';
          icon.alt = '';
          icon.draggable = false;
          icon.src = iconSrc;
          row.appendChild(icon);
        }

        var label = document.createElement('span');
        label.className = 'pick-label';
        label.textContent = choice.label;
        row.appendChild(label);

        row.addEventListener('click', function () {
          if (state.pickerChecked.has(choice.key)) {
            state.pickerChecked.delete(choice.key);
          } else {
            state.pickerChecked.add(choice.key);
          }
          row.setAttribute('aria-checked', state.pickerChecked.has(choice.key) ? 'true' : 'false');
        });
        parts.body.appendChild(row);
      });
    }

    renderChoices();
    showModal(parts);
  }

  function applyGamePicker() {
    var state = NS.state;
    var api = bridge();
    if (api) {
      api.setGameApps(Array.from(state.pickerChecked).join('\n'));
      api.toast('Android games saved.');
    }
    closeModal();
    NS.refreshPlatforms();
    if (state.view === 'games') {
      NS.refreshGames();
    }
  }

  function formatArtNote(status) {
    if (!status || !status.hasKeys) {
      return 'IGDB is off. Box art is optional; games show app icons or letter tiles.';
    }
    if (status.running) {
      return 'Looking up box art…' + (status.missing ? ' ' + status.missing + ' still missing.' : '');
    }
    if (status.error) {
      return status.error;
    }
    if (status.missing > 0) {
      return status.missing + (status.missing === 1 ? ' game has' : ' games have') +
        ' no box art yet.';
    }
    return 'Box art is up to date.';
  }

  function updateArtNote(status) {
    var note = NS._artNote;
    if (note) {
      var text = formatArtNote(status);
      if (note.textContent !== text) {
        note.textContent = text;
      }
    }
    var hint = els().igdbHint;
    if (hint) {
      var shouldHide = !!(status && status.hasKeys);
      if (hint.hidden !== shouldHide) {
        hint.hidden = shouldHide;
      }
    }
  }

  function addSelfUpdateSection(parts, api) {
    makeSection(parts.body, 'APP UPDATE');
    if (!api || typeof api.checkSelfUpdate !== 'function' ||
        typeof api.installSelfUpdate !== 'function') {
      makeNote(parts.body, 'Updates are available in the NetStar Games Android app.');
      return;
    }

    var row = document.createElement('div');
    row.className = 'update-row';
    var text = document.createElement('div');
    text.className = 'update-text';
    var title = document.createElement('span');
    title.className = 'update-title';
    title.textContent = 'NetStar Games';
    var hint = document.createElement('span');
    hint.className = 'update-hint';
    hint.textContent = 'Checking for update…';
    text.appendChild(title);
    text.appendChild(hint);
    row.appendChild(text);

    var updateButton = document.createElement('button');
    updateButton.type = 'button';
    updateButton.className = 'update-button';
    updateButton.textContent = 'Update';
    updateButton.hidden = true;
    row.appendChild(updateButton);
    parts.body.appendChild(row);

    var note = makeNote(parts.body, '');
    var actions = document.createElement('div');
    actions.className = 'update-actions';
    parts.body.appendChild(actions);

    var checkButton = document.createElement('button');
    checkButton.type = 'button';
    checkButton.className = 'settings-action update-action';
    checkButton.textContent = 'Check for update';
    actions.appendChild(checkButton);
    makeNote(parts.body, 'All NetStar app updates are also in NetStar Launcher Settings.');

    var loading = false;

    function render(response) {
      updateButton.hidden = true;
      updateButton.disabled = false;
      updateButton.textContent = 'Update';
      if (!response || !response.ok) {
        hint.textContent = 'Could not check for update';
        note.textContent = (response && response.message) || 'Check your connection and try again.';
        return;
      }
      var update = response.update;
      if (!update) {
        hint.textContent = 'No update information found';
        note.textContent = response.message || 'Try again later.';
        return;
      }
      var installed = update.installedVersion ? 'Installed ' + update.installedVersion : '';
      if (update.available) {
        hint.textContent = installed + '\u2003→\u2003' + (update.availableVersion || 'new version');
        note.textContent = 'An update is ready. The download opens in your browser.';
        updateButton.hidden = false;
      } else if (update.status === 'error' || update.status === 'no-source') {
        hint.textContent = (installed ? installed + ' · ' : '') +
          (update.message || 'No update source');
        note.textContent = '';
      } else {
        hint.textContent = (installed ? installed + ' · ' : '') + 'Up to date';
        note.textContent = 'NetStar Games is up to date.';
      }
    }

    function check(force) {
      if (loading) {
        return;
      }
      loading = true;
      checkButton.disabled = true;
      note.textContent = 'Checking for update…';
      setTimeout(function () {
        var response = null;
        try {
          response = parseJson(api.checkSelfUpdate(!!force), null);
        } catch (error) {
          response = null;
        }
        loading = false;
        checkButton.disabled = false;
        render(response);
      }, 40);
    }

    updateButton.addEventListener('click', function () {
      updateButton.disabled = true;
      updateButton.textContent = 'Opening…';
      note.textContent = 'Opening download…';
      setTimeout(function () {
        var result = null;
        try {
          result = parseJson(api.installSelfUpdate(), null);
        } catch (error) {
          result = null;
        }
        if (result && result.ok) {
          note.textContent = result.message || 'Your browser will download the update. Open the downloaded file to install it.';
          api.toast(result.message || 'Your browser will download the update.');
          return;
        }
        note.textContent = (result && result.message) || 'Could not open the update download.';
        updateButton.disabled = false;
        updateButton.textContent = 'Update';
      }, 40);
    });

    checkButton.addEventListener('click', function () {
      check(true);
    });
    check(false);
  }

  function addIgdbSection(parts, api) {
    makeSection(parts.body, 'BOX ART (IGDB, OPTIONAL)');
    if (!api) {
      makeNote(parts.body, 'IGDB box art is not available.');
      return;
    }
    var settings = parseJson(api.getIgdbSettings ? api.getIgdbSettings() : '{}', {});
    var idLabel = document.createElement('div');
    idLabel.className = 'field-label';
    idLabel.textContent = 'Client ID';
    parts.body.appendChild(idLabel);

    var idInput = document.createElement('input');
    idInput.type = 'text';
    idInput.id = 'igdbClientId';
    idInput.className = 'settings-input';
    idInput.autocomplete = 'off';
    idInput.setAttribute('autocapitalize', 'off');
    idInput.setAttribute('autocorrect', 'off');
    idInput.setAttribute('spellcheck', 'false');
    idInput.placeholder = 'Twitch application Client ID';
    idInput.value = settings.clientId || '';
    parts.body.appendChild(idInput);

    var secretLabel = document.createElement('div');
    secretLabel.className = 'field-label';
    secretLabel.textContent = 'Client Secret';
    parts.body.appendChild(secretLabel);

    var secretInput = document.createElement('input');
    secretInput.type = 'text';
    secretInput.id = 'igdbClientSecret';
    secretInput.className = 'settings-input';
    secretInput.autocomplete = 'off';
    secretInput.setAttribute('autocapitalize', 'off');
    secretInput.setAttribute('autocorrect', 'off');
    secretInput.setAttribute('spellcheck', 'false');
    secretInput.placeholder = 'Twitch application Client Secret';
    secretInput.value = settings.clientSecret || '';
    parts.body.appendChild(secretInput);

    var save = makeAction(parts.body, 'Save IGDB keys', function () {
      var status = parseJson(api.saveIgdbSettings(idInput.value, secretInput.value), {});
      if (status.hasKeys) {
        try {
          status = parseJson(api.startArtLookup(), status);
        } catch (error) {
          // Keep the saved status.
        }
        api.toast('IGDB keys saved. Looking up box art.');
      } else {
        api.toast('IGDB keys cleared.');
      }
      NS.refreshArtStatus();
      if (NS._artNote) {
        NS._artNote.textContent = formatArtNote(status);
      }
    });
    save.className = 'settings-action';

    var note = makeNote(parts.body,
      'Optional. Without keys, games show app icons or letter tiles. Keys are stored as plain text on this phone.');
    var linkButton = document.createElement('button');
    linkButton.type = 'button';
    linkButton.className = 'settings-inline-link';
    linkButton.textContent = 'Open Twitch developer page';
    linkButton.addEventListener('click', function () {
      if (api.openUrl) {
        api.openUrl('https://dev.twitch.tv/console/apps');
      }
    });
    note.appendChild(document.createTextNode(' '));
    note.appendChild(linkButton);

    var artNote = makeNote(parts.body, formatArtNote(NS.state.artStatus));
    NS._artNote = artNote;
    makeAction(parts.body, 'Look up box art', function () {
      var status = parseJson(api.startArtLookup(), {});
      NS.refreshArtStatus();
      if (NS._artNote) {
        NS._artNote.textContent = formatArtNote(status);
      }
      api.toast(status.running ? 'Looking up box art…' : 'Add IGDB keys first.');
    });
  }

  function addEmulatorSection(parts, api) {
    makeSection(parts.body, 'EMULATORS');
    if (!api || typeof api.getEmulatorSettings !== 'function') {
      makeNote(parts.body, 'Emulator choices are not available.');
      return;
    }
    var data = parseJson(api.getEmulatorSettings(), { platforms: [], emulators: [] });
    var platforms = Array.isArray(data.platforms) ? data.platforms : [];
    var emulators = Array.isArray(data.emulators) ? data.emulators : [];
    if (platforms.length === 0) {
      makeNote(parts.body, 'ROM platforms with games appear here after you add a ROM folder.');
      return;
    }
    makeNote(parts.body,
      'Pick an emulator for each platform. Ask Android opens the Open with chooser. RetroArch uses its installed cores.');
    platforms.forEach(function (platform) {
      var label = document.createElement('div');
      label.className = 'field-label';
      label.textContent = platform.name;
      parts.body.appendChild(label);

      var select = document.createElement('select');
      select.className = 'settings-select';
      select.setAttribute('aria-label', 'Emulator for ' + platform.name);
      var ask = document.createElement('option');
      ask.value = '';
      ask.textContent = 'Ask Android (Open with)';
      select.appendChild(ask);
      var found = false;
      emulators.forEach(function (emulator) {
        var option = document.createElement('option');
        option.value = emulator.id;
        option.textContent = emulator.label;
        if (platform.selected && platform.selected === emulator.id) {
          found = true;
        }
        select.appendChild(option);
      });
      if (platform.selected && !found) {
        var missing = document.createElement('option');
        missing.value = platform.selected;
        missing.textContent = platform.selected + ' (not installed)';
        select.appendChild(missing);
      }
      select.value = platform.selected || '';
      select.addEventListener('change', function () {
        if (api.setPlatformEmulator) {
          api.setPlatformEmulator(platform.id, select.value);
          api.toast('Emulator saved.');
        }
      });
      parts.body.appendChild(select);
    });
  }

  function addFolderSection(parts, api) {
    makeSection(parts.body, 'ROM FOLDERS');
    if (!api || typeof api.getRomFolders !== 'function') {
      makeNote(parts.body, 'ROM folders are not available.');
      return;
    }
    var data = parseJson(api.getRomFolders(), {});
    if (!data.allFilesAccess) {
      makeNote(parts.body,
        'Allow file access so NetStar Games can read the default ROM folders in internal storage. Without it, Android games still work.');
      makeAction(parts.body, 'Allow file access', function () {
        if (api.requestStorageAccess) {
          api.requestStorageAccess();
        }
      });
    } else {
      makeNote(parts.body, 'File access is on. NetStar Games reads the default ROM folders in internal storage.');
    }

    var defaults = Array.isArray(data.defaultPaths) ? data.defaultPaths : [];
    makeNote(parts.body,
      'Default folders: ' + defaults.join(' and ') + '. Folder names are RetroArch/Batocera platform slugs such as nes, snes, gba, megadrive, psx, psp.');

    if (data.notice) {
      var warning = makeNote(parts.body, data.notice);
      warning.className = 'settings-note settings-warning';
    }

    var folders = Array.isArray(data.folders) ? data.folders : [];
    if (folders.length === 0) {
      makeNote(parts.body, 'No extra folders. Add one with the system folder picker.');
    }
    folders.forEach(function (folder) {
      var row = document.createElement('div');
      row.className = 'folder-row';
      var text = document.createElement('div');
      text.className = 'folder-text';
      var title = document.createElement('span');
      title.className = 'folder-title';
      title.textContent = folder.name || folder.uri;
      var uri = document.createElement('span');
      uri.className = 'folder-uri';
      uri.textContent = folder.uri;
      text.appendChild(title);
      text.appendChild(uri);
      row.appendChild(text);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'update-button';
      remove.textContent = 'Remove';
      remove.addEventListener('click', function () {
        if (api.removeRomFolder) {
          api.removeRomFolder(folder.uri);
        }
        NS.refreshPlatforms();
        if (NS.state.view === 'games') {
          NS.refreshGames();
        }
        openSettingsModal();
        if (api.toast) {
          api.toast('ROM folder removed.');
        }
      });
      row.appendChild(remove);
      parts.body.appendChild(row);
    });

    makeAction(parts.body, 'Add ROM folder', function () {
      if (api.addRomFolder) {
        api.addRomFolder();
      }
    });
    makeAction(parts.body, 'Refresh now', function () {
      if (api.refreshGames) {
        var platforms = parseJson(api.refreshGames(), []);
        if (Array.isArray(platforms)) {
          NS.state.platforms = platforms;
          renderPlatforms();
        }
      }
      if (NS.state.view === 'games') {
        NS.refreshGames();
      }
      if (api.toast) {
        api.toast('Game list refreshed.');
      }
    });
  }

  function openSettingsModal() {
    var state = NS.state;
    var api = bridge();
    state.modal = 'settings';
    var parts = buildFullScreen('Settings');
    addSelfUpdateSection(parts, api);
    addIgdbSection(parts, api);
    addEmulatorSection(parts, api);
    addFolderSection(parts, api);
    showModal(parts);
  }

  function bindStatic() {
    els().backButton.addEventListener('click', function () {
      NS.showPlatforms();
    });
    els().settingsButton.addEventListener('click', openSettingsModal);
    els().emptyAddAndroid.addEventListener('click', openAndroidGamesPicker);
    els().emptyAddFolder.addEventListener('click', function () {
      var api = bridge();
      if (api && api.addRomFolder) {
        api.addRomFolder();
      }
    });
    els().igdbHintButton.addEventListener('click', openSettingsModal);
    els().addAndroidGamesButton.addEventListener('click', openAndroidGamesPicker);
  }

  NS.buildModal = buildModal;
  NS.buildFullScreen = buildFullScreen;
  NS.parseJson = parseJson;
  NS.closeModal = closeModal;
  NS.openSettingsModal = openSettingsModal;
  NS.openAndroidGamesPicker = openAndroidGamesPicker;
  NS.renderPlatforms = renderPlatforms;
  NS.renderGames = renderGames;
  NS.updateHeader = updateHeader;
  NS.launchGame = launchGame;
  NS.bindStatic = bindStatic;
  NS.updateArtNote = updateArtNote;
})(window.NS);
