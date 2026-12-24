(function (NS) {
  'use strict';

  NS.state = {
    palette: '',
    view: 'platforms',
    platformId: null,
    platformName: '',
    platformFolder: '',
    platforms: [],
    configured: false,
    folderName: '',
    catalogueUri: '',
    catalogueError: '',
    hasStorageAccess: false,
    games: [],
    gamesError: '',
    jobs: [],
    jobsRaw: '[]',
    platformQuery: '',
    gameQuery: '',
    modal: null
  };
  NS.els = {};

  NS.$ = function (id) {
    return document.getElementById(id);
  };

  NS.bridge = function () {
    return window.NetStar || null;
  };

  function parse(raw, fallback) {
    try {
      var value = JSON.parse(raw || '');
      if (value && typeof value === 'object') {
        return value;
      }
    } catch (error) {
      // Use the fallback below.
    }
    return fallback;
  }
  NS.parse = parse;

  NS.refreshTheme = function () {
    var api = NS.bridge();
    var raw = '';
    if (api && typeof api.getPalette === 'function') {
      try {
        raw = api.getPalette() || '';
      } catch (error) {
        raw = '';
      }
    }
    var next = /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : NS.DEFAULT_PALETTE;
    if (next === NS.state.palette) {
      return false;
    }
    NS.state.palette = next;
    if (NS.applyTheme) {
      NS.applyTheme(next, NS.els.backdrop);
    }
    return true;
  };

  NS.refreshCatalogue = function () {
    var api = NS.bridge();
    var data = { configured: false, folderName: '', uri: '', error: '', platforms: [] };
    if (api && typeof api.getCatalogue === 'function') {
      data = parse(api.getCatalogue(), data);
    }
    NS.state.configured = !!data.configured;
    NS.state.folderName = typeof data.folderName === 'string' ? data.folderName : '';
    NS.state.catalogueUri = typeof data.uri === 'string' ? data.uri : '';
    NS.state.catalogueError = typeof data.error === 'string' ? data.error : '';
    var platforms = Array.isArray(data.platforms) ? data.platforms : [];
    NS.state.platforms = platforms.filter(function (platform) {
      return platform && typeof platform.id === 'number' && typeof platform.name === 'string';
    });
    NS.renderPlatforms();
    NS.updateHeader();
  };

  NS.refreshGames = function () {
    var api = NS.bridge();
    var state = NS.state;
    if (!state.platformId || !api || typeof api.getGames !== 'function') {
      NS.renderGames();
      return;
    }
    var data = parse(api.getGames(String(state.platformId)), { games: [], error: '' });
    var games = Array.isArray(data.games) ? data.games : [];
    state.games = games.filter(function (game) {
      return game && typeof game.id === 'number' && typeof game.name === 'string';
    });
    state.gamesError = typeof data.error === 'string' ? data.error : '';
    NS.renderGames();
    NS.updateHeader();
  };

  NS.openPlatform = function (id, name, folder) {
    var state = NS.state;
    state.view = 'games';
    state.platformId = id;
    state.platformName = name || String(id);
    state.platformFolder = folder || '';
    state.games = [];
    state.gamesError = '';
    state.gameQuery = '';
    if (NS.els.gameFilter) {
      NS.els.gameFilter.value = '';
    }
    window.scrollTo(0, 0);
    NS.renderGames();
    NS.updateHeader();
    NS.refreshGames();
  };

  NS.showPlatforms = function () {
    var state = NS.state;
    state.view = 'platforms';
    state.platformId = null;
    state.platformName = '';
    state.platformFolder = '';
    state.games = [];
    state.gamesError = '';
    state.gameQuery = '';
    window.scrollTo(0, 0);
    NS.renderPlatforms();
    NS.updateHeader();
  };

  NS.refreshDownloads = function () {
    var api = NS.bridge();
    var raw = '[]';
    if (api && typeof api.getDownloads === 'function') {
      try {
        raw = api.getDownloads() || '[]';
      } catch (error) {
        raw = '[]';
      }
    }
    if (raw === NS.state.jobsRaw) {
      return false;
    }
    NS.state.jobsRaw = raw;
    var jobs = parse(raw, []);
    NS.state.jobs = Array.isArray(jobs) ? jobs.filter(function (job) {
      return job && typeof job.id === 'number' && typeof job.state === 'string';
    }) : [];
    NS.renderQueue();
    NS.updateGameRows();
    NS.updateHeader();
    return true;
  };

  function refreshAndRender() {
    NS.refreshTheme();
    NS.refreshCatalogue();
    NS.refreshDownloads();
    if (NS.state.view === 'games' && NS.state.platformId !== null) {
      NS.refreshGames();
    }
    if (NS.state.modal === 'settings' && NS.openSettingsModal) {
      var oldBody = document.querySelector('#modalRoot .modal-body');
      var oldScroll = oldBody ? oldBody.scrollTop : 0;
      NS.openSettingsModal();
      var newBody = document.querySelector('#modalRoot .modal-body');
      if (newBody) {
        newBody.scrollTop = oldScroll;
      }
    }
  }

  window.netstarOnResume = function () {
    refreshAndRender();
  };

  window.netstarHandleBack = function () {
    if (NS.state.modal) {
      NS.closeModal();
      return true;
    }
    if (NS.state.view === 'games') {
      NS.showPlatforms();
      return true;
    }
    return false;
  };

  function startPolling() {
    setInterval(function () {
      var api = NS.bridge();
      if (!api) {
        return;
      }
      NS.refreshDownloads();
    }, 700);
  }

  function init() {
    NS.els.backdrop = NS.$('backdrop');
    NS.els.screenTitle = NS.$('screenTitle');
    NS.els.screenSub = NS.$('screenSub');
    NS.els.backButton = NS.$('backButton');
    NS.els.settingsButton = NS.$('settingsButton');
    NS.els.platformView = NS.$('platformView');
    NS.els.queuePanel = NS.$('queuePanel');
    NS.els.queueList = NS.$('queueList');
    NS.els.reloadButton = NS.$('reloadButton');
    NS.els.platformFilterWrap = NS.$('platformFilterWrap');
    NS.els.platformFilter = NS.$('platformFilter');
    NS.els.platformList = NS.$('platformList');
    NS.els.emptyCatalogue = NS.$('emptyCatalogue');
    NS.els.gamesView = NS.$('gamesView');
    NS.els.gamesPlatformLabel = NS.$('gamesPlatformLabel');
    NS.els.gamesCount = NS.$('gamesCount');
    NS.els.gameFilterWrap = NS.$('gameFilterWrap');
    NS.els.gameFilter = NS.$('gameFilter');
    NS.els.gameList = NS.$('gameList');
    NS.els.emptyGames = NS.$('emptyGames');
    NS.els.modalRoot = NS.$('modalRoot');

    NS.refreshTheme();
    NS.bindStatic();
    NS.refreshCatalogue();
    NS.refreshDownloads();
    NS.updateHeader();
    startPolling();

    var api = NS.bridge();
    if (api && typeof api.hasStorageAccess === 'function') {
      try {
        NS.state.hasStorageAccess = !!api.hasStorageAccess();
      } catch (error) {
        NS.state.hasStorageAccess = false;
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window.NS);
