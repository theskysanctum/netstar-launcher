'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { app, shell } = require('electron')

const apps = require('./apps')
const favicons = require('./favicons')
const { launchMaximized } = require('./launch-maximized')
const programs = require('./programs')
const parental = require('./parental')
// The browser games FMHY's gaming page files by genre: each row carries the category it is drawn
// under, so the Web chip's strip sorts them without a second table in here.
const WEB_GAMES_FMHY = require('./webgames-sites')

const PROGRAM_FILES = process.env.ProgramFiles || 'C:\\Program Files'
const PROGRAM_FILES_X86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
const LOCAL_APPDATA = process.env.LOCALAPPDATA || ''
const APPDATA = process.env.APPDATA || ''
const PROGRAM_DATA = process.env.ProgramData || 'C:\\ProgramData'
// A launcher installed somewhere the catalog does not know still leaves a Start Menu shortcut here.
const START_MENU = [
  APPDATA && path.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  path.join(PROGRAM_DATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
].filter(Boolean)

// The Gaming tab's launchers are a fixed set, in this order: every one here is always on the tab,
// whether or not it is installed. One whose executable is found at a usual install place, or in the
// Apps tab (which is how a launcher installed anywhere else turns up), is live and carries the name
// and logo that entry has. One with a shop address but no client on this PC opens that address
// instead, so a storefront without its launcher installed is still one click from its games. Another
// storefront is one more line here.
const CATALOG = [
  {
    id: 'steam',
    name: 'Steam',
    names: ['steam'],
    paths: [
      path.join(PROGRAM_FILES_X86, 'Steam', 'steam.exe'),
      path.join(PROGRAM_FILES, 'Steam', 'steam.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'Steam', 'steam.exe'),
    ],
    url: 'https://store.steampowered.com/',
  },
  {
    id: 'heroic',
    name: 'Heroic',
    names: ['heroic', 'heroic games launcher'],
    paths: [
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'Heroic', 'Heroic.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'Heroic Games Launcher', 'Heroic.exe'),
      path.join(PROGRAM_FILES, 'Heroic Games Launcher', 'Heroic.exe'),
      path.join(PROGRAM_FILES_X86, 'Heroic Games Launcher', 'Heroic.exe'),
    ],
    url: 'https://heroicgameslauncher.com/',
  },
  // RecompLauncher is a launcher rather than a shop, so its tile opens its own window; its usual
  // per-user and per-machine install places are enough to find it.
  {
    id: 'recomplauncher',
    name: 'RecompLauncher',
    names: ['recomplauncher', 'recomp launcher'],
    paths: [
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'RecompLauncher', 'recomplauncher.exe'),
      path.join(PROGRAM_FILES, 'RecompLauncher', 'recomplauncher.exe'),
      path.join(PROGRAM_FILES_X86, 'RecompLauncher', 'recomplauncher.exe'),
    ],
    url: 'https://github.com/elripalda/RecompLauncher/releases/latest',
  },
  {
    id: 'epic',
    name: 'Epic Games',
    names: ['epic games launcher', 'epicgameslauncher', 'epic games'],
    paths: [
      path.join(PROGRAM_FILES_X86, 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'),
      path.join(PROGRAM_FILES, 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'),
    ],
    url: 'https://store.epicgames.com/',
  },
  {
    id: 'gog',
    name: 'GOG Galaxy',
    names: ['gog galaxy', 'galaxyclient', 'gog'],
    paths: [
      path.join(PROGRAM_FILES_X86, 'GOG Galaxy', 'GalaxyClient.exe'),
      path.join(PROGRAM_FILES, 'GOG Galaxy', 'GalaxyClient.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'GOG Galaxy', 'GalaxyClient.exe'),
    ],
    url: 'https://www.gog.com/galaxy',
  },
  {
    id: 'ubisoft',
    name: 'Ubisoft Connect',
    names: ['ubisoft connect', 'ubisoftconnect', 'uplay'],
    paths: [
      path.join(PROGRAM_FILES_X86, 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe'),
      path.join(PROGRAM_FILES, 'Ubisoft', 'Ubisoft Game Launcher', 'UbisoftConnect.exe'),
    ],
    url: 'https://ubisoftconnect.com/',
  },
  {
    id: 'ea',
    name: 'EA app',
    names: ['ea app', 'ea desktop', 'eadesktop', 'origin'],
    paths: [
      path.join(PROGRAM_FILES, 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'),
      path.join(PROGRAM_FILES_X86, 'Electronic Arts', 'EA Desktop', 'EA Desktop', 'EADesktop.exe'),
      path.join(PROGRAM_FILES_X86, 'Origin', 'Origin.exe'),
    ],
    url: 'https://www.ea.com/ea-app',
  },
  {
    id: 'amazon',
    name: 'Amazon Games',
    names: ['amazon games', 'amazon games app', 'amazon games launcher'],
    paths: [LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Amazon Games', 'App', 'Amazon Games.exe')],
    url: 'https://gaming.amazon.com/',
  },
  {
    id: 'itch',
    name: 'itch.io',
    names: ['itch', 'itch.io'],
    paths: [
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'itch', 'itch.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'itch', 'itch.exe'),
    ],
    url: 'https://itch.io/app',
  },
  // Flashpoint keeps a browser-game archive rather than a library this tab can read, so the tile is
  // its launcher: one install holds tens of thousands of played-in-the-browser games and animations.
  {
    id: 'flashpoint',
    name: 'Flashpoint',
    names: ['flashpoint', 'flashpoint archive', 'flashpoint infinity'],
    // The Infinity installer puts the launcher in a Launcher folder; older copies sit at the root,
    // so both are looked for, Launcher first.
    paths: [
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Flashpoint', 'Launcher', 'Flashpoint.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'Flashpoint', 'Launcher', 'Flashpoint.exe'),
      path.join('C:\\', 'Flashpoint', 'Launcher', 'Flashpoint.exe'),
      path.join(PROGRAM_FILES, 'Flashpoint', 'Launcher', 'Flashpoint.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Flashpoint', 'Flashpoint.exe'),
      LOCAL_APPDATA && path.join(LOCAL_APPDATA, 'Programs', 'Flashpoint', 'Flashpoint.exe'),
      path.join('C:\\', 'Flashpoint', 'Flashpoint.exe'),
      path.join(PROGRAM_FILES, 'Flashpoint', 'Flashpoint.exe'),
    ],
    url: 'https://flashpointarchive.org/',
  },
  {
    id: 'battlenet',
    name: 'Battle.net',
    names: ['battle.net', 'battlenet'],
    paths: [
      path.join(PROGRAM_FILES_X86, 'Battle.net', 'Battle.net Launcher.exe'),
      path.join(PROGRAM_FILES, 'Battle.net', 'Battle.net Launcher.exe'),
    ],
    url: 'https://download.battle.net/',
  },
  {
    id: 'rockstar',
    name: 'Rockstar',
    names: ['rockstar games launcher', 'rockstargameslauncher'],
    paths: [
      path.join(PROGRAM_FILES, 'Rockstar Games', 'Launcher', 'Launcher.exe'),
      path.join(PROGRAM_FILES_X86, 'Rockstar Games', 'Launcher', 'Launcher.exe'),
    ],
    url: 'https://socialclub.rockstargames.com/rockstar-games-launcher',
  },
  // The adult storefronts are shops and downloaders rather than launchers with a library to read, so
  // their tile is the shop itself. They are the ones parental controls hide, and they carry the
  // stores category so the Adult strip sorts them to a chip of their own instead of Other.
  //
  // Hentai and eroge shops in English: the big multi-genre storefronts that sell or hand out the
  // games themselves.
  { id: 'nutaku', name: 'Nutaku', names: ['nutaku'], paths: [], url: 'https://www.nutaku.net/', category: 'stores', adult: true },
  { id: 'dlsite', name: 'DLsite', names: ['dlsite', 'dlsite nest'], paths: [], url: 'https://www.dlsite.com/', category: 'stores', adult: true },
  { id: 'kagura', name: 'Kagura Games', names: ['kagura games'], paths: [], url: 'https://www.kaguragames.com/', category: 'stores', adult: true },
  { id: 'jast', name: 'JAST USA', names: ['jast usa', 'jastusa'], paths: [], url: 'https://jastusa.com/', category: 'stores', adult: true },
  { id: 'mangagamer', name: 'MangaGamer', names: ['mangagamer'], paths: [], url: 'https://www.mangagamer.com/', category: 'stores', adult: true },
  { id: 'fakku', name: 'FAKKU', names: ['fakku'], paths: [], url: 'https://www.fakku.net/', category: 'stores', adult: true },
  { id: 'jlist', name: 'J-List', names: ['j-list', 'jlist'], paths: [], url: 'https://www.jlist.com/', category: 'stores', adult: true },
  { id: 'denpasoft', name: 'Denpasoft', names: ['denpasoft'], paths: [], url: 'https://denpasoft.com/', category: 'stores', adult: true },
  { id: 'nekonyan', name: 'NekoNyan', names: ['nekonyan'], paths: [], url: 'https://nekonyansoft.com/', category: 'stores', adult: true },
  { id: 'shiravune', name: 'Shiravune', names: ['shiravune'], paths: [], url: 'https://shiravune.com/', category: 'stores', adult: true },
  // The Japanese doujin shops: doujin games, CG collections and sound works, new and second hand.
  { id: 'fanza', name: 'FANZA', names: ['fanza', 'dmm', 'dmm game player'], paths: [], url: 'https://www.dmm.co.jp/digital/pcgame/', category: 'stores', adult: true },
  { id: 'getchu', name: 'Getchu', names: ['getchu'], paths: [], url: 'https://www.getchu.com/', category: 'stores', adult: true },
  { id: 'melonbooks', name: 'Melonbooks', names: ['melonbooks'], paths: [], url: 'https://www.melonbooks.co.jp/', category: 'stores', adult: true },
  { id: 'toranoana', name: 'Toranoana', names: ['toranoana'], paths: [], url: 'https://www.toranoana.jp/', category: 'stores', adult: true },
  { id: 'booth', name: 'BOOTH', names: ['booth'], paths: [], url: 'https://booth.pm/', category: 'stores', adult: true },
  { id: 'gyutto', name: 'Gyutto', names: ['gyutto'], paths: [], url: 'https://www.gyutto.com/', category: 'stores', adult: true },
  { id: 'digiket', name: 'DiGiket', names: ['digiket'], paths: [], url: 'https://www.digiket.com/', category: 'stores', adult: true },
  { id: 'doujinrepublic', name: 'Doujin Republic', names: ['doujin republic'], paths: [], url: 'https://doujinrepublic.com/', category: 'stores', adult: true },
  { id: 'sofmap', name: 'Sofmap', names: ['sofmap'], paths: [], url: 'https://www.sofmap.com/', category: 'stores', adult: true },
  { id: 'mandarake', name: 'Mandarake', names: ['mandarake'], paths: [], url: 'https://www.mandarake.co.jp/', category: 'stores', adult: true },
  { id: 'surugaya', name: 'Suruga-ya', names: ['surugaya', 'suruga-ya'], paths: [], url: 'https://www.suruga-ya.jp/', category: 'stores', adult: true },
  // 3DCG and the games built around it: renders, interactive scenes and the worlds people meet in.
  { id: 'affect3d', name: 'Affect3D', names: ['affect3d'], paths: [], url: 'https://affect3d.com/', category: 'stores', adult: true },
  { id: 'thrixxx', name: 'ThriXXX', names: ['thrixxx'], paths: [], url: 'https://www.thrixxx.com/', category: 'stores', adult: true },
  { id: '3dxchat', name: '3DXChat', names: ['3dxchat'], paths: [], url: 'https://3dxchat.com/', category: 'stores', adult: true },
  // Furry: the game indexes, the marketplaces and the community that sells and trades the art.
  { id: 'kemono-games', name: 'Kemono Games', names: ['kemono games'], paths: [], url: 'https://kemono.games/', category: 'stores', adult: true },
  { id: 'playfurrygames', name: 'Furrygames', names: ['furrygames'], paths: [], url: 'https://playfurrygames.com/', category: 'stores', adult: true },
  { id: 'dealersden', name: 'The Dealers Den', names: ['dealers den'], paths: [], url: 'https://www.thedealersden.com/', category: 'stores', adult: true },
  { id: 'bad-dragon', name: 'Bad Dragon', names: ['bad dragon'], paths: [], url: 'https://bad-dragon.com/', category: 'stores', adult: true },
  { id: 'furaffinity', name: 'FurAffinity', names: ['furaffinity'], paths: [], url: 'https://www.furaffinity.net/', category: 'stores', adult: true },
  { id: 'ych', name: 'YCH.commishes', names: ['ych'], paths: [], url: 'https://ych.commishes.com/', category: 'stores', adult: true },
  // Sex toy and wellness shops: the merchandise the adult shelves are about as much as the games are.
  { id: 'adam-and-eve', name: 'Adam & Eve', names: ['adam & eve', 'adamandeve'], paths: [], url: 'https://www.adamandeve.com/', category: 'stores', adult: true },
  { id: 'lovehoney', name: 'Lovehoney', names: ['lovehoney'], paths: [], url: 'https://www.lovehoney.com/', category: 'stores', adult: true },
  { id: 'pinkcherry', name: 'PinkCherry', names: ['pinkcherry'], paths: [], url: 'https://www.pinkcherry.com/', category: 'stores', adult: true },
  { id: 'babeland', name: 'Babeland', names: ['babeland'], paths: [], url: 'https://www.babeland.com/', category: 'stores', adult: true },
  { id: 'good-vibes', name: 'Good Vibrations', names: ['good vibrations', 'goodvibes'], paths: [], url: 'https://www.goodvibes.com/', category: 'stores', adult: true },
  { id: 'shevibe', name: 'SheVibe', names: ['shevibe'], paths: [], url: 'https://shevibe.com/', category: 'stores', adult: true },
  { id: 'fleshlight', name: 'Fleshlight', names: ['fleshlight'], paths: [], url: 'https://www.fleshlight.com/', category: 'stores', adult: true },
  { id: 'doc-johnson', name: 'Doc Johnson', names: ['doc johnson'], paths: [], url: 'https://www.docjohnson.com/', category: 'stores', adult: true },
  { id: 'lelo', name: 'LELO', names: ['lelo'], paths: [], url: 'https://www.lelo.com/', category: 'stores', adult: true },
  { id: 'we-vibe', name: 'We-Vibe', names: ['we-vibe', 'wevibe'], paths: [], url: 'https://www.we-vibe.com/', category: 'stores', adult: true },
  { id: 'svakom', name: 'Svakom', names: ['svakom'], paths: [], url: 'https://www.svakom.com/', category: 'stores', adult: true },
  { id: 'satisfyer', name: 'Satisfyer', names: ['satisfyer'], paths: [], url: 'https://www.satisfyer.com/', category: 'stores', adult: true },
  { id: 'fun-factory', name: 'Fun Factory', names: ['fun factory'], paths: [], url: 'https://www.funfactory.com/', category: 'stores', adult: true },
  // Fetish and gear shops, where the toys and the clothes that go with them are sold.
  { id: 'stockroom', name: 'Stockroom', names: ['stockroom'], paths: [], url: 'https://www.stockroom.com/', category: 'stores', adult: true },
  { id: 'extreme-restraints', name: 'Extreme Restraints', names: ['extreme restraints'], paths: [], url: 'https://www.extreme-restraints.com/', category: 'stores', adult: true },
  { id: 'libidex', name: 'Libidex', names: ['libidex'], paths: [], url: 'https://www.libidex.com/', category: 'stores', adult: true },
  { id: 'honour-clothing', name: 'Honour Clothing', names: ['honour clothing'], paths: [], url: 'https://honourclothing.com/', category: 'stores', adult: true },
  { id: 'regulation', name: 'Regulation', names: ['regulation'], paths: [], url: 'https://www.regulation.co.uk/', category: 'stores', adult: true },
  { id: 'uberkinky', name: 'Uberkinky', names: ['uberkinky'], paths: [], url: 'https://www.uberkinky.co.uk/', category: 'stores', adult: true },
  // Adult film shops and video on demand: the studios' own catalogues, bought or streamed.
  { id: 'adult-dvd-empire', name: 'Adult DVD Empire', names: ['adult dvd empire'], paths: [], url: 'https://www.adultdvdempire.com/', category: 'stores', adult: true },
  { id: 'hotmovies', name: 'HotMovies', names: ['hotmovies'], paths: [], url: 'https://www.hotmovies.com/', category: 'stores', adult: true },
  { id: 'aebn', name: 'AEBN', names: ['aebn'], paths: [], url: 'https://www.aebn.com/', category: 'stores', adult: true },
  { id: 'nakedsword', name: 'NakedSword', names: ['nakedsword'], paths: [], url: 'https://www.nakedsword.com/', category: 'stores', adult: true },
  { id: 'belami', name: 'BelAmi', names: ['belami'], paths: [], url: 'https://www.belamionline.com/', category: 'stores', adult: true },
  { id: 'falcon-studios', name: 'Falcon Studios', names: ['falcon studios'], paths: [], url: 'https://www.falconstudios.com/', category: 'stores', adult: true },
  { id: 'raging-stallion', name: 'Raging Stallion', names: ['raging stallion'], paths: [], url: 'https://www.ragingstallion.com/', category: 'stores', adult: true },
  { id: 'lucas-entertainment', name: 'Lucas Entertainment', names: ['lucas entertainment'], paths: [], url: 'https://www.lucasentertainment.com/', category: 'stores', adult: true },
]

// The adult browser games and portals, drawn on the Games tab's Adult chip beside the adult shops.
// The shops NetStar Shell already ships (Nutaku, DLsite, Kagura, JAST, MangaGamer) and the adult sites on the
// Entertainment tab (Gamcore, F95zone, Nutaku) are not repeated here: one site is one tile, and the
// chip that is open is the place to find it.
const ADULT_WEB_GAMES = [
  { id: 'bestporngames', name: 'Best Porn Games', url: 'https://bestporngames.com/', adult: true },
  { id: 'funny-games-adult', name: 'Funny Games · Adult', url: 'https://www.funny-games.biz/adult.html', adult: true },
  { id: 'mopoga', name: 'Mopoga', url: 'https://mopoga.com/', adult: true },
  { id: 'lewdzone', name: 'Lewdzone', url: 'https://lewdzone.com/', adult: true },
  { id: 'hentai-heroes', name: 'Hentai Heroes', url: 'https://www.hentaiheroes.com/', adult: true },
  { id: 'playclassic-adult', name: 'Play Classic · Adult', url: 'https://playclassic.games/theme/adult', adult: true },
  { id: 'itch-adult', name: 'itch.io · Adult', url: 'https://itch.io/games/tag-adult', adult: true },
  { id: 'lustnexus', name: 'LustNexus', url: 'https://lustnexus.com/', adult: true },
  { id: 'sexgames-cc', name: 'SexGames.cc', url: 'https://www.sexgames.cc/', adult: true },
  { id: 'comdotgame', name: 'Comdotgame', url: 'https://www.comdotgame.com/', adult: true },
  { id: 'lewd-ninja', name: 'Lewd.ninja', url: 'https://lewdninja.com/', adult: true },
  { id: 'games-of-desire', name: 'Games of Desire', url: 'https://www.gamesofdesire.com/', adult: true },
  { id: 'erogames', name: 'EroGames', url: 'https://www.erogames.com/', adult: true },
  // The communities, forums and hubs the portals point at: F95zone and its neighbours, where the games
  // are catalogued, patched and talked over rather than just listed.
  { id: 'f95zone', name: 'F95zone', url: 'https://f95zone.to/', adult: true },
  { id: 'lewdcorner', name: 'LewdCorner', url: 'https://lewdcorner.com/', adult: true },
  { id: 'loverslab', name: 'LoversLab', url: 'https://www.loverslab.com/', adult: true },
  { id: 'fenoxo-forums', name: 'Fenoxo Forums', url: 'https://forum.fenoxo.com/', adult: true },
  { id: 'fenoxo-games', name: 'Fenoxo Games', url: 'https://www.fenoxo.com/play-games/', adult: true },
  { id: 'im3d', name: 'im3D', url: 'https://im3d.com/', adult: true },
  { id: 'eroticgames', name: 'EroticGames.com', url: 'https://www.eroticgames.com/', adult: true },
  { id: 'sexgames-xxx', name: 'SexGames.xxx', url: 'https://sexgames.xxx/', adult: true },
  // More portals, then the niches that the big portals file too shallowly: otome and furry have shelves
  // of their own. FapForFun answers a challenge to anything without a browser, so a fetch sees its
  // interstitial while Brave gets the site.
  { id: 'fapforfun', name: 'FapForFun', url: 'https://fapforfun.net/', adult: true },
  { id: 'lewdspot', name: 'Lewdspot', url: 'https://lewdspot.com/', adult: true },
  { id: 'hentaigames-app', name: 'Hentai Games', url: 'https://www.hentaigames.app/', adult: true },
  { id: 'otome', name: 'Otome', url: 'https://otome.com/', adult: true },
  { id: 'otome-games', name: 'Otome Games Online', url: 'https://otome.gg/', adult: true },
  { id: 'playfurrygames', name: 'PlayFurryGames', url: 'https://playfurrygames.com/', adult: true },
  { id: 'kemono-games', name: 'Kemono Games', url: 'https://kemono.games/', adult: true },
  // Every other site Best Porn Games lists, one tile each: see electron/adultgames-sites.js.
  // `npm run adultgames` rereads its front page and rewrites that file.
  ...require('./adultgames-sites'),
]

// The web games. They used to sit on the Web tab as websites, but they are games: they live on the
// Games tab now and open in Brave's app mode, exactly as the sites on the Entertainment tab do.
const WEB_GAMES = [
  // The arcades and portals.
  { id: 'poki', name: 'Poki', url: 'https://poki.com/' },
  { id: 'crazygames', name: 'CrazyGames', url: 'https://www.crazygames.com/' },
  { id: 'newgrounds', name: 'Newgrounds', url: 'https://www.newgrounds.com/' },
  { id: 'armor-games', name: 'Armor Games', url: 'https://armorgames.com/' },
  { id: 'kongregate', name: 'Kongregate', url: 'https://www.kongregate.com/' },
  { id: 'game-jolt', name: 'Game Jolt', url: 'https://gamejolt.com/' },
  { id: 'miniclip', name: 'Miniclip', url: 'https://www.miniclip.com/' },
  { id: 'coolmath-games', name: 'Coolmath Games', url: 'https://www.coolmathgames.com/' },
  { id: 'y8', name: 'Y8', url: 'https://www.y8.com/' },
  { id: 'friv', name: 'Friv', url: 'https://www.friv.com/' },
  { id: 'silvergames', name: 'Silvergames', url: 'https://www.silvergames.com/' },
  { id: 'addicting-games', name: 'Addicting Games', url: 'https://www.addictinggames.com/' },
  { id: 'agame', name: 'Agame', url: 'https://www.agame.com/' },
  { id: 'nitrome', name: 'Nitrome', url: 'https://www.nitrome.com/' },
  { id: 'html5games', name: 'HTML5 Games', url: 'https://html5games.com/' },
  { id: 'kizi', name: 'Kizi', url: 'https://www.kizi.com/' },
  { id: 'primarygames', name: 'PrimaryGames', url: 'https://www.primarygames.com/' },
  { id: 'gamesgames', name: 'Gamesgames', url: 'https://www.gamesgames.com/' },
  { id: 'spele', name: 'Spele', url: 'https://www.spele.nl/' },
  { id: 'gameflare', name: 'Gameflare', url: 'https://www.gameflare.com/' },
  { id: 'freeonlinegames', name: 'Free Online Games', url: 'https://www.freeonlinegames.com/' },
  { id: 'pogo', name: 'Pogo', url: 'https://www.pogo.com/' },
  { id: 'neopets', name: 'Neopets', url: 'https://www.neopets.com/' },
  { id: '4399', name: '4399', url: 'https://www.4399.com/' },
  { id: 'internet-arcade', name: 'Internet Arcade', url: 'https://archive.org/details/internetarcade' },
  // The worlds and the browser games with their own site.
  { id: 'roblox', name: 'Roblox', url: 'https://www.roblox.com/' },
  { id: 'minecraft-classic', name: 'Minecraft Classic', url: 'https://classic.minecraft.net/' },
  { id: 'slither', name: 'Slither.io', url: 'https://slither.io/' },
  { id: 'agar', name: 'Agar.io', url: 'https://agar.io/' },
  { id: 'diep', name: 'Diep.io', url: 'https://diep.io/' },
  { id: 'shellshock', name: 'Shell Shockers', url: 'https://shellshock.io/' },
  { id: 'krunker', name: 'Krunker', url: 'https://krunker.io/' },
  { id: 'zombs-royale', name: 'Zombs Royale', url: 'https://zombsroyale.io/' },
  { id: 'venge', name: 'Venge', url: 'https://venge.io/' },
  { id: 'bloxd', name: 'Bloxd.io', url: 'https://bloxd.io/' },
  // The games that are played with other people.
  { id: 'chess-com', name: 'Chess.com', url: 'https://www.chess.com/' },
  { id: 'lichess', name: 'Lichess', url: 'https://lichess.org/' },
  { id: 'board-game-arena', name: 'Board Game Arena', url: 'https://boardgamearena.com/' },
  { id: 'skribbl', name: 'Skribbl.io', url: 'https://skribbl.io/' },
  { id: 'gartic-phone', name: 'Gartic Phone', url: 'https://garticphone.com/' },
  { id: 'codenames', name: 'Codenames', url: 'https://codenames.game/' },
  // The puzzles and the ones to pass five minutes with.
  { id: 'geo-guessr', name: 'GeoGuessr', url: 'https://www.geoguessr.com/' },
  { id: 'seterra', name: 'Seterra', url: 'https://seterra.com/' },
  { id: 'nyt-games', name: 'NYT Games', url: 'https://www.nytimes.com/games' },
  { id: 'sudoku', name: 'Sudoku.com', url: 'https://sudoku.com/' },
  { id: '2048', name: '2048', url: 'https://play2048.co/' },
  { id: 'minesweeper', name: 'Minesweeper', url: 'https://minesweeper.online/' },
  { id: 'solitaired', name: 'Solitaired', url: 'https://solitaired.com/' },
  { id: 'cardgames-io', name: 'CardGames.io', url: 'https://cardgames.io/' },
  { id: 'tetris', name: 'Tetris', url: 'https://tetris.com/play-tetris' },
  // The rest of the browser games, harvested from FMHY's gaming page: see electron/webgames-sites.js.
  // They carry their own category, the same ids the Games strip uses.
  ...WEB_GAMES_FMHY,
  // The adult browser games. They are web games like the rest — they open in Brave's app mode — but
  // they are only in the list while the parental section is open, so a locked launcher has neither
  // their names nor their addresses to draw.
  ...ADULT_WEB_GAMES,
]

// Where each shipped web game sits on the Games tab's Web category strip. The hand-added ones carry
// their own category in games.json; anything not named here is Other.
const WEB_GAME_CATEGORY = {
  poki: 'arcade',
  crazygames: 'arcade',
  newgrounds: 'arcade',
  'armor-games': 'arcade',
  kongregate: 'arcade',
  'game-jolt': 'arcade',
  miniclip: 'arcade',
  'coolmath-games': 'arcade',
  y8: 'arcade',
  friv: 'arcade',
  silvergames: 'arcade',
  'addicting-games': 'arcade',
  agame: 'arcade',
  nitrome: 'arcade',
  html5games: 'arcade',
  kizi: 'arcade',
  primarygames: 'arcade',
  gamesgames: 'arcade',
  spele: 'arcade',
  gameflare: 'arcade',
  freeonlinegames: 'arcade',
  pogo: 'arcade',
  neopets: 'arcade',
  4399: 'arcade',
  'internet-arcade': 'arcade',
  roblox: 'adventure',
  'minecraft-classic': 'adventure',
  slither: 'arcade',
  agar: 'arcade',
  diep: 'arcade',
  shellshock: 'action',
  krunker: 'action',
  'zombs-royale': 'action',
  venge: 'action',
  bloxd: 'adventure',
  'chess-com': 'strategy',
  lichess: 'strategy',
  'board-game-arena': 'tabletop',
  skribbl: 'tabletop',
  'gartic-phone': 'tabletop',
  codenames: 'tabletop',
  'geo-guessr': 'puzzle',
  seterra: 'puzzle',
  'nyt-games': 'puzzle',
  sudoku: 'puzzle',
  2048: 'puzzle',
  minesweeper: 'puzzle',
  solitaired: 'puzzle',
  'cardgames-io': 'tabletop',
  tetris: 'arcade',
}

// Icons are read once per run: this list is asked for when the launcher opens its page.
const icons = new Map() // executable -> data URL

// A launcher's own mark. It wins over the executable's icon: Windows hands back a small icon, which
// looks soft on a TV, while these are the launchers' real logos.
const ASSETS = path.join(__dirname, '..', 'assets')
const BUNDLED_LOGOS = {
  steam: path.join(ASSETS, 'steam.svg'),
  heroic: path.join(ASSETS, 'heroic.png'),
}
// The storefront marks, one file per catalog id, so a shop can be given its logo by dropping a file
// in — an SVG drawn by hand or a PNG taken from the shop's own icon. One without a file here wears
// its shop's own favicon instead.
const STORE_LOGOS = path.join(ASSETS, 'store')
const logos = new Map() // id -> data URL

function expand(value) {
  return String(value || '').replace(/%([^%]+)%/g, (match, name) => process.env[name] ?? match)
}

function exists(target) {
  if (!target) return false
  try {
    fs.accessSync(target)
    return true
  } catch {
    return false
  }
}

// The store tile's client is looked for in the catalog's usual places first, then in the Apps tab, and
// last in the Start Menu: a launcher installed anywhere else still leaves a shortcut there that
// carries its own name. This is what keeps a store tile from opening its website over an app that is
// already on this PC.
let shortcuts = null

function startMenuShortcuts() {
  if (shortcuts) return shortcuts
  shortcuts = []
  const walk = (dir, depth) => {
    if (depth > 4) return
    let items = []
    try {
      items = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const item of items) {
      const full = path.join(dir, item.name)
      if (item.isDirectory()) {
        walk(full, depth + 1)
        continue
      }
      if (path.extname(item.name).toLowerCase() !== '.lnk') continue
      let target = full
      try {
        // The executable behind the shortcut, so the tile wears its icon and starts it directly.
        const link = shell.readShortcutLink(full)
        if (link && link.target && exists(link.target)) target = link.target
      } catch {
        // a shortcut that cannot be read is still startable as it stands
      }
      shortcuts.push({ name: path.basename(item.name, path.extname(item.name)).trim().toLowerCase(), target })
    }
  }
  for (const dir of START_MENU) walk(dir, 0)
  return shortcuts
}

function shortcutFor(entry) {
  const found = startMenuShortcuts().find((shortcut) => entry.names.includes(shortcut.name))
  return found ? found.target : ''
}

// The Apps entry for this launcher, when the user added it: it says where the thing lives and
// carries the icon its tile shows.
function inApps(entry, list) {
  return list.find((program) => {
    const name = String(program.name || '').trim().toLowerCase()
    if (entry.names.includes(name)) return true
    const target = String(program.target || '')
    const file = path.basename(target, path.extname(target)).toLowerCase()
    return Boolean(file) && entry.names.includes(file)
  })
}

async function iconOf(target) {
  const known = icons.get(target)
  if (known !== undefined) return known
  let url = ''
  try {
    const image = await app.getFileIcon(target, { size: 'large' })
    if (image && !image.isEmpty()) url = image.toDataURL()
  } catch {
    url = ''
  }
  icons.set(target, url)
  return url
}

function logoFile(id) {
  if (BUNDLED_LOGOS[id]) return BUNDLED_LOGOS[id]
  for (const extension of ['.svg', '.png']) {
    const file = path.join(STORE_LOGOS, `${id}${extension}`)
    if (exists(file)) return file
  }
  return ''
}

function bundledLogo(id) {
  const file = logoFile(id)
  if (!file) return ''
  if (logos.has(id)) return logos.get(id)
  let url = ''
  try {
    const type = path.extname(file).toLowerCase() === '.svg' ? 'image/svg+xml' : 'image/png'
    url = `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
  } catch {
    url = ''
  }
  logos.set(id, url)
  return url
}

// A storefront with no bundled mark wears the shop's own icon, fetched the way the web games' are:
// the cached one now, and a fresh one on the next open when this is the first look.
function storeFavicon(url, name) {
  const known = favicons.peek(url)
  if (known) return known
  favicons.refresh(url)
  return favicons.letter(url, name)
}

// What the last listing found, so pressing a launcher does not rebuild the list (and refresh the web
// games' favicons) just to read a target that is already known.
let snapshot = null

async function list() {
  let apps = []
  try {
    apps = (await programs.list()).programs
  } catch {
    // the Apps list only widens what is found; the usual install places still count
  }
  // The adult stores belong to the Adult section, which only exists once a PIN has been set and the
  // switch is off. While it does not, they are left out of the list itself: not drawn, and their
  // names never reach the page.
  const parentalControls = await parental.state().catch(() => ({ pinSet: false, hidden: false, unlocked: false }))
  // The stores are allowed by the switch and opened by the session unlock; a locked launcher lists
  // them nowhere at all.
  const xratedGone = !parentalControls.pinSet || parentalControls.hidden || !parentalControls.unlocked
  const games = []
  for (const entry of CATALOG) {
    if (xratedGone && entry.adult) continue
    const added = inApps(entry, apps)
    const target = added ? added.target : entry.paths.map(expand).find(exists) || shortcutFor(entry) || ''
    const bundled = bundledLogo(entry.id)
    // Nothing to read an icon from until the launcher is there; then its shop's icon, then its
    // initial, stands in.
    const icon =
      bundled || (target && ((added && added.icon) || (await iconOf(target)))) || (entry.url ? storeFavicon(entry.url, entry.name) : '')
    games.push({
      id: entry.id,
      name: entry.name,
      target,
      // The shop the tile opens when its client is not installed here.
      url: entry.url || '',
      // Adult shops get their own chip on the Games tab, and parental controls take them away.
      adult: Boolean(entry.adult),
      // The category the shelf files the tile under: the adult shops are stores, and a launcher that
      // names none lands under Other.
      category: entry.category || '',
      icon,
    })
  }
  // A web game's tile wears the site's icon, fetched the way the Web tab's did.
  await favicons.load()
  const webGames = WEB_GAMES.filter((entry) => !(xratedGone && entry.adult)).map((entry) => ({
    id: `web:${entry.id}`,
    kind: 'web',
    // Shipped, so it is drawn like a launcher tile: permanent, with no edit or remove buttons.
    builtin: true,
    name: entry.name,
    url: entry.url,
    category: entry.category || WEB_GAME_CATEGORY[entry.id] || 'other',
    // The adult ones sit on the Adult chip, and parental controls take them away with the shops.
    adult: Boolean(entry.adult),
    icon: favicons.peek(entry.url) || favicons.letter(entry.url, entry.name),
  }))
  // Behind the list, a few at a time: the Web chip ships four hundred-odd games, and asking for every
  // icon at once floods the network and rewrites the icon cache that many times in a row. Icons already
  // in the cache are skipped, so only a first run, or a week's worth of them, does the round of fetches.
  refreshWebGameIcons(xratedGone)

  snapshot = { games, webGames }
  return snapshot
}

const ICON_NOTIFY_MS = 250

/**
 * Asks for the web game icons that are missing or old; the icon worker fetches them a few at a time,
 * so the list is not held up behind them and neither is the launcher. An adult game is not asked for
 * while the parental section is shut: a locked launcher does not reach out to those sites, and the
 * tile is not in the list to wear the icon anyway. Unlocking asks for the whole list again, and the
 * worker skips the icons it already has, so the new tiles are fetched then rather than at the next
 * restart.
 */
function refreshWebGameIcons(xratedGone) {
  for (const entry of WEB_GAMES) {
    if (xratedGone && entry.adult) continue
    favicons.refresh(entry.url)
  }
}

const iconListeners = new Set()

// A fetched icon reaches the drawn tiles through this, so the Adult tiles fill in one by one
// instead of waiting for the list to be asked for again.
function onGameIcons(callback) {
  iconListeners.add(callback)
}

let iconNotifyTimer = null
const iconDirty = new Set()

// The fetch reports the origin it just stored, so only the tiles on that origin are looked at:
// walking all eleven hundred for every icon would parse eleven hundred URLs per icon.
favicons.onChange((origin) => {
  if (!snapshot) return
  for (const game of snapshot.webGames) {
    if (!game.url.startsWith(origin)) continue
    const icon = favicons.peek(game.url)
    if (icon && icon !== game.icon) {
      game.icon = icon
      iconDirty.add(game)
    }
  }
  if (!iconDirty.size || iconNotifyTimer) return
  // Icons land a handful at a time; the tiles are told once per moment rather than once per icon,
  // so a first run does not rebuild the Games grid hundreds of times in a row.
  iconNotifyTimer = setTimeout(() => {
    iconNotifyTimer = null
    const icons = [...iconDirty].map((game) => ({ id: game.id, icon: game.icon }))
    iconDirty.clear()
    for (const callback of iconListeners) {
      try {
        callback(icons)
      } catch {
        // a listener that throws must not stop the others
      }
    }
  }, ICON_NOTIFY_MS)
})

async function launch(id) {
  const key = String(id || '')
  // A web game opens in Brave's app mode, the same path a website on the Web tab takes.
  if (key.startsWith('web:')) {
    const entry = WEB_GAMES.find((item) => `web:${item.id}` === key)
    if (!entry) return { ok: false, error: 'That web game is not here.' }
    return apps.launchUrl(entry.url)
  }

  const found = snapshot || (await list())

  const game = found.games.find((item) => item.id === key)
  if (!game) return { ok: false, error: 'That app is not installed.' }
  // A storefront with no client on this PC opens its shop, so the tile is never a dead end.
  if (!game.target && game.url) return apps.launchUrl(game.url)
  // openPath starts the executable, or follows a shortcut; the helper then maximizes its window.
  return launchMaximized(game.target)
}

module.exports = { list, launch, WEB_GAMES, onGameIcons }
