(function (NS) {
  'use strict';

  var GAME_LIMIT = 300;

  function els() {
    return NS.els;
  }

  function bridge() {
    return NS.bridge();
  }

  function parseJson(raw, fallback) {
    return NS.parse ? NS.parse(raw, fallback) : fallback;
  }

  function formatBytes(bytes) {
    var value = Number(bytes) || 0;
    if (!value) {
      return '';
    }
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var size = value;
    var unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    return (size >= 100 || unit < 2 ? Math.round(size) : size.toFixed(1)) + ' ' + units[unit];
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

  function emptyAction(parent, label, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-action empty-action';
    button.textContent = label;
    button.addEventListener('click', onClick);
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
    els().modalRoot.textContent = '';
  }

  // --- Header -------------------------------------------------------------------------------

  function activeJobsCount() {
    return (NS.state.jobs || []).filter(function (job) {
      return job.state === 'queued' || job.state === 'downloading';
    }).length;
  }

  function filteredGames() {
    var state = NS.state;
    var query = String(state.gameQuery || '').trim().toLowerCase();
    var games = state.games || [];
    if (!query) {
      return games;
    }
    return games.filter(function (game) {
      return String(game.name || '').toLowerCase().indexOf(query) >= 0;
    });
  }

  function updateHeader() {
    var state = NS.state;
    var inGames = state.view === 'games';
    els().platformView.hidden = inGames;
    els().gamesView.hidden = !inGames;
    els().backButton.hidden = !inGames;
    els().reloadButton.hidden = !state.configured || inGames;

    if (inGames) {
      var shown = filteredGames();
      els().screenTitle.textContent = state.platformName || 'RGSX';
      var countText = state.gameQuery
        ? shown.length + ' of ' + state.games.length + ' games'
        : state.games.length + (state.games.length === 1 ? ' game' : ' games');
      els().screenSub.textContent = countText
        + (state.platformFolder ? ' \u00b7 ' + state.platformFolder : '');
      els().gamesPlatformLabel.textContent = String(state.platformName || '').toUpperCase();
      els().gamesCount.textContent = String(state.gameQuery ? shown.length : state.games.length);
      els().platformFilterWrap.hidden = true;
    } else {
      els().screenTitle.textContent = 'RGSX';
      var sub;
      if (!state.configured) {
        sub = 'No catalogue folder';
      } else if (state.catalogueError) {
        sub = 'Catalogue could not be read';
      } else {
        sub = state.platforms.length
          + (state.platforms.length === 1 ? ' platform \u00b7 ' : ' platforms \u00b7 ')
          + (state.folderName || 'catalogue');
        var active = activeJobsCount();
        if (active > 0) {
          sub += ' \u00b7 ' + active + ' downloading';
        }
      }
      els().screenSub.textContent = sub;
      els().platformFilterWrap.hidden = !(state.configured && state.platforms.length > 0);
    }
  }

  // --- Platforms ----------------------------------------------------------------------------

  function platformArtNode(platform) {
    var api = bridge();
    var src = '';
    if (platform.hasArt && api && typeof api.getPlatformArt === 'function') {
      try {
        src = api.getPlatformArt(String(platform.id)) || '';
      } catch (error) {
        src = '';
      }
    }
    if (src) {
      var image = document.createElement('img');
      image.className = 'platform-art';
      image.alt = '';
      image.draggable = false;
      image.src = src;
      return image;
    }
    var tile = document.createElement('span');
    tile.className = 'platform-art fallback';
    tile.setAttribute('aria-hidden', 'true');
    tile.textContent = String(platform.name || '?').trim().charAt(0).toUpperCase() || '?';
    return tile;
  }

  function renderPlatforms() {
    var state = NS.state;
    var list = els().platformList;
    list.textContent = '';
    var query = String(state.platformQuery || '').trim().toLowerCase();
    var shown = (state.platforms || []).filter(function (platform) {
      if (!query) {
        return true;
      }
      return String(platform.name || '').toLowerCase().indexOf(query) >= 0
        || String(platform.folder || '').toLowerCase().indexOf(query) >= 0;
    });

    shown.forEach(function (platform) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-row platform-row';
      row.setAttribute('aria-label', platform.name);

      var text = document.createElement('span');
      text.className = 'platform-text';
      var label = document.createElement('span');
      label.className = 'app-row-label';
      label.textContent = platform.name;
      var folder = document.createElement('span');
      folder.className = 'platform-folder';
      folder.textContent = platform.folder || '';
      text.appendChild(label);
      text.appendChild(folder);

      row.appendChild(platformArtNode(platform));
      row.appendChild(text);
      row.addEventListener('click', function () {
        NS.openPlatform(platform.id, platform.name, platform.folder);
      });
      list.appendChild(row);
    });

    var empty = els().emptyCatalogue;
    empty.textContent = '';
    var showEmpty = shown.length === 0;
    empty.hidden = !showEmpty;
    if (showEmpty) {
      var api = bridge();
      var title = document.createElement('span');
      title.className = 'empty-title';
      var hint = document.createElement('span');
      hint.className = 'empty-hint';
      var actions = document.createElement('div');
      actions.className = 'empty-actions';
      if (!state.configured) {
        title.textContent = 'No catalogue folder yet';
        hint.textContent = 'Choose a folder on this phone that holds RGSX catalogue JSON files, such as snes.json or platforms.json.';
        emptyAction(actions, 'Choose catalogue folder', function () {
          if (api && api.chooseCatalogue) {
            api.chooseCatalogue();
          }
        });
      } else if (state.catalogueError) {
        title.textContent = 'Catalogue could not be read';
        hint.textContent = state.catalogueError;
        emptyAction(actions, 'Choose another folder', function () {
          if (api && api.chooseCatalogue) {
            api.chooseCatalogue();
          }
        });
        emptyAction(actions, 'Reload catalogue', function () {
          if (api && api.reloadCatalogue) {
            api.reloadCatalogue();
          }
          NS.refreshCatalogue();
        });
      } else if (query) {
        title.textContent = 'No platforms match that filter';
        hint.textContent = 'Try another name or clear the filter.';
      } else {
        title.textContent = 'No platforms in this catalogue';
        hint.textContent = 'Add platform JSON files to the folder, such as snes.json, then tap Reload.';
      }
      empty.appendChild(title);
      empty.appendChild(hint);
      if (actions.childNodes.length > 0) {
        empty.appendChild(actions);
      }
    }
    updateHeader();
  }

  // --- Download queue -----------------------------------------------------------------------

  function jobForGame(platformId, gameId) {
    var jobs = NS.state.jobs || [];
    for (var i = 0; i < jobs.length; i += 1) {
      var job = jobs[i];
      if (Number(job.platformId) === Number(platformId)
          && Number(job.gameId) === Number(gameId)) {
        return job;
      }
    }
    return null;
  }

  function gameJob(game) {
    var job = jobForGame(NS.state.platformId, game.id);
    if (!job || job.state === 'failed' || job.state === 'cancelled') {
      return null;
    }
    return job;
  }

  function statusLabel(job) {
    if (job.state === 'queued') {
      return 'Queued';
    }
    if (job.state === 'downloading') {
      var total = job.bytes ? ' of ' + formatBytes(job.bytes) : '';
      return formatBytes(job.received) + total;
    }
    if (job.state === 'done') {
      return 'Done';
    }
    if (job.state === 'failed') {
      return job.error || 'Failed';
    }
    return 'Cancelled';
  }

  function renderQueue() {
    var jobs = NS.state.jobs || [];
    var panel = els().queuePanel;
    var list = els().queueList;
    list.textContent = '';
    if (!jobs.length) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    var api = bridge();
    jobs.forEach(function (job) {
      var row = document.createElement('div');
      row.className = 'queue-row ' + job.state;

      var head = document.createElement('div');
      head.className = 'queue-head';

      var text = document.createElement('div');
      text.className = 'queue-text';
      var title = document.createElement('span');
      title.className = 'queue-title';
      title.textContent = job.name || job.fileName || 'Download';
      var meta = document.createElement('span');
      meta.className = 'queue-meta';
      meta.textContent = (job.platformName ? job.platformName + ' \u00b7 ' : '') + statusLabel(job);
      text.appendChild(title);
      text.appendChild(meta);
      head.appendChild(text);

      var action = document.createElement('button');
      action.type = 'button';
      action.className = 'queue-button';
      if (job.state === 'queued' || job.state === 'downloading') {
        action.textContent = 'Cancel';
        action.addEventListener('click', function () {
          if (api && api.cancelDownload) {
            api.cancelDownload(String(job.id));
            NS.refreshDownloads();
          }
        });
      } else {
        action.textContent = 'Clear';
        action.addEventListener('click', function () {
          if (api && api.clearDownload) {
            api.clearDownload(String(job.id));
            NS.refreshDownloads();
          }
        });
      }
      head.appendChild(action);

      var track = document.createElement('div');
      track.className = 'progress-track';
      var fill = document.createElement('div');
      fill.className = 'progress-fill';
      var ratio = job.bytes > 0 ? Math.min(1, job.received / job.bytes)
        : (job.state === 'done' ? 1 : 0);
      fill.style.width = Math.round(ratio * 100) + '%';
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      list.appendChild(row);
    });
  }

  // --- Games --------------------------------------------------------------------------------

  function badgeFor(source) {
    if (source === 'torrent') {
      return { text: 'Torrent', kind: 'torrent' };
    }
    if (source === 'magnet') {
      return { text: 'Magnet', kind: 'magnet' };
    }
    if (source === 'hoster') {
      return { text: 'Hoster', kind: 'hoster' };
    }
    if (source === 'unsupported') {
      return { text: 'Link', kind: 'hoster' };
    }
    return null;
  }

  function sourceReason(source) {
    if (source === 'torrent' || source === 'magnet') {
      return 'Torrent and magnet links are not supported in this version.';
    }
    if (source === 'hoster') {
      return 'Hoster links such as 1fichier are not supported in this version.';
    }
    return 'This row is not a direct http(s) file link.';
  }

  function applyJobToRow(game, button, progress, fill, job) {
    button.classList.remove('is-unsupported', 'is-busy');
    button.disabled = false;
    button.title = '';
    progress.hidden = true;
    fill.style.width = '0%';

    if (job) {
      if (job.state === 'queued') {
        button.textContent = 'Queued';
        button.disabled = true;
        button.classList.add('is-busy');
        return;
      }
      if (job.state === 'downloading') {
        button.textContent = 'Downloading\u2026';
        button.disabled = true;
        button.classList.add('is-busy');
        progress.hidden = false;
        var ratio = job.bytes > 0 ? Math.min(1, job.received / job.bytes) : 0;
        fill.style.width = Math.round(ratio * 100) + '%';
        return;
      }
      if (job.state === 'done') {
        button.textContent = 'Downloaded';
        button.disabled = true;
        return;
      }
    }
    if (game.source !== 'direct') {
      button.textContent = 'Not supported';
      button.disabled = true;
      button.classList.add('is-unsupported');
      button.title = sourceReason(game.source);
      return;
    }
    button.textContent = 'Download';
  }

  function updateGameRows() {
    var state = NS.state;
    if (state.view !== 'games') {
      return;
    }
    var rows = document.querySelectorAll('#gameList .game-row');
    for (var i = 0; i < rows.length; i += 1) {
      var row = rows[i];
      var gameId = Number(row.getAttribute('data-game-id'));
      var game = null;
      for (var j = 0; j < state.games.length; j += 1) {
        if (Number(state.games[j].id) === gameId) {
          game = state.games[j];
          break;
        }
      }
      if (!game) {
        continue;
      }
      var button = row.querySelector('.download-button');
      var progress = row.querySelector('.row-progress');
      var fill = row.querySelector('.row-progress-fill');
      if (!button || !progress || !fill) {
        continue;
      }
      applyJobToRow(game, button, progress, fill, gameJob(game));
    }
  }

  function requestDownload(game) {
    var api = bridge();
    if (!api || typeof api.download !== 'function') {
      return;
    }
    var result = parseJson(api.download(String(NS.state.platformId), String(game.id)), null);
    if (!result || !result.ok) {
      if (api.toast) {
        api.toast((result && result.error) || 'That download could not be queued.');
      }
      updateGameRows();
      return;
    }
    NS.refreshDownloads();
  }

  function gameRow(game) {
    var row = document.createElement('div');
    row.className = 'app-row game-row';
    row.setAttribute('data-game-id', String(game.id));

    var text = document.createElement('div');
    text.className = 'game-text';
    var title = document.createElement('span');
    title.className = 'app-row-label game-name';
    title.textContent = game.name;

    var meta = document.createElement('span');
    meta.className = 'game-meta';
    var sizeText = game.size || (game.bytes ? formatBytes(game.bytes) : '');
    if (sizeText) {
      meta.appendChild(document.createTextNode(sizeText));
    }
    var badge = badgeFor(game.source);
    if (badge) {
      if (meta.childNodes.length > 0) {
        meta.appendChild(document.createTextNode(' '));
      }
      var tag = document.createElement('span');
      tag.className = 'game-badge ' + badge.kind;
      tag.textContent = badge.text;
      meta.appendChild(tag);
    }
    text.appendChild(title);
    if (meta.childNodes.length > 0) {
      text.appendChild(meta);
    }

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'download-button';
    button.addEventListener('click', function () {
      requestDownload(game);
    });

    var progress = document.createElement('div');
    progress.className = 'row-progress';
    progress.hidden = true;
    var fill = document.createElement('div');
    fill.className = 'row-progress-fill';
    progress.appendChild(fill);

    row.appendChild(text);
    row.appendChild(button);
    row.appendChild(progress);
    return row;
  }

  function renderGames() {
    var state = NS.state;
    var list = els().gameList;
    list.textContent = '';
    var shown = filteredGames();
    var visible = shown.slice(0, GAME_LIMIT);
    visible.forEach(function (game) {
      list.appendChild(gameRow(game));
    });
    updateGameRows();

    var empty = els().emptyGames;
    empty.textContent = '';
    var title = '';
    var hint = '';
    if (state.gamesError && state.games.length === 0) {
      title = 'Could not read this platform';
      hint = state.gamesError;
    } else if (shown.length === 0) {
      if (state.gameQuery) {
        title = 'No games match that filter';
        hint = 'Try another name or clear the filter.';
      } else {
        title = 'No games in this platform file';
        hint = 'Add rows to the platform JSON file, then tap Reload on the platform list.';
      }
    } else if (shown.length > GAME_LIMIT) {
      title = 'Showing the first ' + GAME_LIMIT + ' of ' + shown.length;
      hint = 'Type in the filter to narrow the list.';
    }
    empty.hidden = !title;
    if (title) {
      var titleNode = document.createElement('span');
      titleNode.className = 'empty-title';
      titleNode.textContent = title;
      var hintNode = document.createElement('span');
      hintNode.className = 'empty-hint';
      hintNode.textContent = hint;
      empty.appendChild(titleNode);
      empty.appendChild(hintNode);
    }
    updateHeader();
  }

  // --- Settings -----------------------------------------------------------------------------

  function addSelfUpdateSection(parts, api) {
    makeSection(parts.body, 'APP UPDATE');
    if (!api || typeof api.checkSelfUpdate !== 'function' ||
        typeof api.installSelfUpdate !== 'function') {
      makeNote(parts.body, 'Updates are available in the NetStar RGSX Android app.');
      return;
    }

    var row = document.createElement('div');
    row.className = 'update-row';
    var text = document.createElement('div');
    text.className = 'update-text';
    var title = document.createElement('span');
    title.className = 'update-title';
    title.textContent = 'NetStar RGSX';
    var hint = document.createElement('span');
    hint.className = 'update-hint';
    hint.textContent = 'Checking for update\u2026';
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
        hint.textContent = installed + '\u2003\u2192\u2003' + (update.availableVersion || 'new version');
        note.textContent = 'An update is ready. The download opens in your browser.';
        updateButton.hidden = false;
      } else if (update.status === 'error' || update.status === 'no-source') {
        hint.textContent = (installed ? installed + ' \u00b7 ' : '') +
          (update.message || 'No update source');
        note.textContent = '';
      } else {
        hint.textContent = (installed ? installed + ' \u00b7 ' : '') + 'Up to date';
        note.textContent = 'NetStar RGSX is up to date.';
      }
    }

    function check(force) {
      if (loading) {
        return;
      }
      loading = true;
      checkButton.disabled = true;
      note.textContent = 'Checking for update\u2026';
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
      updateButton.textContent = 'Opening\u2026';
      note.textContent = 'Opening download\u2026';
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

  function addCatalogueSection(parts, api) {
    var state = NS.state;
    makeSection(parts.body, 'CATALOGUE');
    makeNote(parts.body,
      'Use the same folder layout as the Windows NetStar RGSX app: one JSON file per platform (snes.json, megadrive.json), an optional platforms.json, and optional artwork/<id>.png pictures.');

    var row = document.createElement('div');
    row.className = 'folder-row';
    var text = document.createElement('div');
    text.className = 'folder-text';
    var title = document.createElement('span');
    title.className = 'folder-title';
    title.textContent = state.configured ? (state.folderName || 'Catalogue folder') : 'No catalogue folder chosen';
    var uri = document.createElement('span');
    uri.className = 'folder-uri';
    uri.textContent = state.configured ? (state.catalogueUri || '') : '';
    text.appendChild(title);
    if (uri.textContent) {
      text.appendChild(uri);
    }
    row.appendChild(text);
    parts.body.appendChild(row);

    if (state.configured && state.catalogueError) {
      var warning = makeNote(parts.body, state.catalogueError);
      warning.className = 'settings-note settings-warning';
    }

    makeAction(parts.body, state.configured ? 'Choose another catalogue folder' : 'Choose catalogue folder', function () {
      if (api && api.chooseCatalogue) {
        api.chooseCatalogue();
      }
    });
    if (state.configured) {
      makeAction(parts.body, 'Reload catalogue', function () {
        if (api && api.reloadCatalogue) {
          api.reloadCatalogue();
        }
        NS.refreshCatalogue();
        if (api && api.toast) {
          api.toast('Catalogue reloaded.');
        }
      });
      makeAction(parts.body, 'Remove catalogue', function () {
        if (api && api.removeCatalogue) {
          api.removeCatalogue();
        }
        NS.refreshCatalogue();
        openSettingsModal();
        if (api && api.toast) {
          api.toast('Catalogue folder removed.');
        }
      });
    }
  }

  function addRomSection(parts, api) {
    makeSection(parts.body, 'ROM FOLDER');
    makeNote(parts.body,
      'Direct http(s) downloads go to /storage/emulated/0/roms/<platform folder>/. NetStar Games reads this folder after Refresh now in its Settings.');

    var allowed = false;
    if (api && typeof api.hasStorageAccess === 'function') {
      try {
        allowed = !!api.hasStorageAccess();
      } catch (error) {
        allowed = false;
      }
    }
    NS.state.hasStorageAccess = allowed;
    if (allowed) {
      makeNote(parts.body, 'File access is on. NetStar RGSX can write to the ROM folder.');
    } else {
      var warning = makeNote(parts.body,
        'Allow file access so NetStar RGSX can write downloads to /storage/emulated/0/roms/.');
      warning.className = 'settings-note settings-warning';
      makeAction(parts.body, 'Allow file access', function () {
        if (api && api.requestStorageAccess) {
          api.requestStorageAccess();
        }
      });
    }
    makeNote(parts.body,
      'Torrent, magnet and hoster links are shown with a badge, but this version downloads direct http(s) links only. Downloads stop when you leave NetStar RGSX; a partial file resumes the next time you tap Download.');
  }

  function openSettingsModal() {
    var api = bridge();
    NS.state.modal = 'settings';
    var parts = buildFullScreen('Settings');
    addSelfUpdateSection(parts, api);
    addCatalogueSection(parts, api);
    addRomSection(parts, api);
    showModal(parts);
  }

  // --- Static bindings ----------------------------------------------------------------------

  function reloadCatalogue() {
    var api = bridge();
    if (api && api.reloadCatalogue) {
      api.reloadCatalogue();
    }
    NS.refreshCatalogue();
    if (api && api.toast) {
      api.toast('Catalogue reloaded.');
    }
  }

  function bindStatic() {
    els().backButton.addEventListener('click', function () {
      NS.showPlatforms();
    });
    els().settingsButton.addEventListener('click', openSettingsModal);
    els().reloadButton.addEventListener('click', reloadCatalogue);
    els().platformFilter.addEventListener('input', function () {
      NS.state.platformQuery = els().platformFilter.value || '';
      NS.renderPlatforms();
    });
    els().gameFilter.addEventListener('input', function () {
      NS.state.gameQuery = els().gameFilter.value || '';
      NS.renderGames();
    });
  }

  NS.buildModal = buildModal;
  NS.buildFullScreen = buildFullScreen;
  NS.closeModal = closeModal;
  NS.openSettingsModal = openSettingsModal;
  NS.renderPlatforms = renderPlatforms;
  NS.renderGames = renderGames;
  NS.renderQueue = renderQueue;
  NS.updateGameRows = updateGameRows;
  NS.updateHeader = updateHeader;
  NS.bindStatic = bindStatic;
})(window.NS);
