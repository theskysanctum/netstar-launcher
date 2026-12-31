'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const { app } = require('electron')

const favicons = require('./favicons')
const siteIcons = require('./site-icons')
const adultProxy = require('./adult-proxy')
const { launchAndMaximize } = require('./launch-maximized')
const parental = require('./parental')
const { readJson, writeJson } = require('./store-file')
const XRATED_SITES = require('./xrated-sites')
const SHOPPING_SITES = require('./shopping-sites')
const FMHY = require('./fmhy-sites')
const fmhyLive = require('./fmhy-live')
const { hostOf } = require('./fmhy-source')
const INDEX_SITES = require('./index-sites')
const MEGATHREAD_SITES = require('./megathread-sites')
// An older harvest exported the rows on their own, without the sections' labels. The launcher has to
// start from either file, so the plain array is read as the sites: spreading undefined at require time
// would stop NetStar Shell before its window opened. An old file has no sorts, so the page draws none.
const FMHY_SITES = Array.isArray(FMHY) ? FMHY : FMHY.sites || []
const FMHY_SORTS = Array.isArray(FMHY) ? {} : FMHY.sorts || {}
const { bravePath } = require('./required-apps')

let cache = null
let store = null

// A mark shipped with the launcher, named after the site's id: some of the built-in tiles wear a
// mark of their own rather than whatever favicon the site happens to serve. The file lives in
// assets/sites, so a site whose icon is poor (or missing) gets a sharp one without a store entry.
const SITE_ICONS = path.join(__dirname, '..', 'assets', 'sites')
const siteMarks = new Map()

function shippedIcon(id) {
  if (siteMarks.has(id)) return siteMarks.get(id)
  let url = ''
  for (const extension of ['.svg', '.png']) {
    const file = path.join(SITE_ICONS, `${id}${extension}`)
    if (!fs.existsSync(file)) continue
    const type = extension === '.svg' ? 'image/svg+xml' : 'image/png'
    try {
      url = `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
    } catch {
      url = ''
    }
    break
  }
  siteMarks.set(id, url)
  return url
}

// The chips the Entertainment tab is sorted by, in the order they are drawn.
const KINDS = new Set(['video', 'music', 'social', 'cloud', 'books', 'shopping', 'xrated'])

/**
 * A site's chip. Anything unset, and anything older stores wrote without one, is a video site. The
 * chip that is Social now was Photos, so a site saved under that name still lands on the same sort
 * of tile rather than being pushed back to Video.
 */
function cleanKind(value) {
  if (value === 'photos') return 'social'
  return KINDS.has(value) ? value : 'video'
}

// What a site costs: free to use, free with a paid tier on top, or paid. The Entertainment grid's
// left-hand strip filters on it and a tile that is not free wears $ or ? in its corner.
const TIERS = new Set(['free', 'freemium', 'premium'])

/**
 * A site's cost. A site added by hand, and anything older stores wrote without one, reads as free
 * rather than being given a price it may not have.
 */
function cleanTier(value) {
  const tier = String(value || '').trim().toLowerCase()
  return TIERS.has(tier) ? tier : 'free'
}

// NetStar Shell's built-in Web tab, each with the chip it belongs on. These are not written to the user's
// site store: they ship with NetStar Shell, cannot be removed, and are shown apart from the sites the user
// adds. Social and Cloud ship empty: a site added there is what fills them. Adult ships out of
// xrated-sites.js, which is just as permanent and is folded in beside these.
const CORE_WEBSITES = [
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/', kind: 'video', tier: 'freemium' },
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/', kind: 'video', tier: 'premium' },
  { id: 'prime-video', name: 'Prime Video', url: 'https://www.primevideo.com/', kind: 'video', tier: 'premium' },
  { id: 'disney-plus', name: 'Disney+', url: 'https://www.disneyplus.com/', kind: 'video', tier: 'premium' },
  { id: 'hulu', name: 'Hulu', url: 'https://www.hulu.com/', kind: 'video', tier: 'premium' },
  { id: 'max', name: 'Max', url: 'https://www.max.com/', kind: 'video', tier: 'premium' },
  { id: 'peacock', name: 'Peacock', url: 'https://www.peacocktv.com/', kind: 'video', tier: 'freemium' },
  { id: 'paramount-plus', name: 'Paramount+', url: 'https://www.paramountplus.com/', kind: 'video', tier: 'premium' },
  { id: 'apple-tv-plus', name: 'Apple TV+', url: 'https://tv.apple.com/', kind: 'video', tier: 'premium' },
  { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv/', kind: 'video', tier: 'freemium' },
  { id: 'crunchyroll', name: 'Crunchyroll', url: 'https://www.crunchyroll.com/', kind: 'video', tier: 'freemium' },
  // The free, ad-supported services, the film libraries, the anime sites and the live video ones.
  { id: 'tubi', name: 'Tubi', url: 'https://tubitv.com/', kind: 'video', tier: 'free' },
  { id: 'pluto-tv', name: 'Pluto TV', url: 'https://pluto.tv/', kind: 'video', tier: 'free' },
  { id: 'roku-channel', name: 'The Roku Channel', url: 'https://therokuchannel.roku.com/', kind: 'video', tier: 'free' },
  { id: 'plex', name: 'Plex', url: 'https://app.plex.tv/', kind: 'video', tier: 'freemium' },
  { id: 'fandango-at-home', name: 'Fandango at Home', url: 'https://athome.fandango.com/', kind: 'video', tier: 'premium' },
  { id: 'mubi', name: 'MUBI', url: 'https://mubi.com/', kind: 'video', tier: 'premium' },
  { id: 'shudder', name: 'Shudder', url: 'https://www.shudder.com/', kind: 'video', tier: 'premium' },
  { id: 'criterion-channel', name: 'The Criterion Channel', url: 'https://www.criterionchannel.com/', kind: 'video', tier: 'premium' },
  { id: 'amc-plus', name: 'AMC+', url: 'https://www.amcplus.com/', kind: 'video', tier: 'premium' },
  { id: 'starz', name: 'Starz', url: 'https://www.starz.com/', kind: 'video', tier: 'premium' },
  { id: 'britbox', name: 'BritBox', url: 'https://www.britbox.com/', kind: 'video', tier: 'premium' },
  { id: 'discovery-plus', name: 'Discovery+', url: 'https://www.discoveryplus.com/', kind: 'video', tier: 'premium' },
  { id: 'kanopy', name: 'Kanopy', url: 'https://www.kanopy.com/', kind: 'video', tier: 'free' },
  { id: 'hoopla', name: 'Hoopla', url: 'https://www.hoopladigital.com/', kind: 'video', tier: 'free' },
  { id: 'iqiyi', name: 'iQIYI', url: 'https://www.iq.com/', kind: 'video', tier: 'freemium' },
  { id: 'viki', name: 'Viki', url: 'https://www.viki.com/', kind: 'video', tier: 'freemium' },
  { id: 'hidive', name: 'HIDIVE', url: 'https://www.hidive.com/', kind: 'video', tier: 'premium' },
  { id: 'kick', name: 'Kick', url: 'https://kick.com/', kind: 'video', tier: 'free' },
  { id: 'rumble', name: 'Rumble', url: 'https://rumble.com/', kind: 'video', tier: 'free' },
  { id: 'dailymotion', name: 'Dailymotion', url: 'https://www.dailymotion.com/', kind: 'video', tier: 'free' },
  { id: 'vimeo', name: 'Vimeo', url: 'https://vimeo.com/', kind: 'video', tier: 'freemium' },
  { id: 'nebula', name: 'Nebula', url: 'https://nebula.tv/', kind: 'video', tier: 'premium' },
  { id: 'espn-plus', name: 'ESPN+', url: 'https://plus.espn.com/', kind: 'video', tier: 'premium' },
  { id: 'dazn', name: 'DAZN', url: 'https://www.dazn.com/', kind: 'video', tier: 'premium' },
  { id: 'youtube-music', name: 'YouTube Music', url: 'https://music.youtube.com/', kind: 'music', tier: 'freemium' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', kind: 'music', tier: 'freemium' },
  { id: 'apple-music', name: 'Apple Music', url: 'https://music.apple.com/', kind: 'music', tier: 'premium' },
  { id: 'amazon-music', name: 'Amazon Music', url: 'https://music.amazon.com/', kind: 'music', tier: 'freemium' },
  { id: 'pandora', name: 'Pandora', url: 'https://www.pandora.com/', kind: 'music', tier: 'freemium' },
  { id: 'soundcloud', name: 'SoundCloud', url: 'https://soundcloud.com/', kind: 'music', tier: 'freemium' },
  { id: 'tidal', name: 'Tidal', url: 'https://tidal.com/', kind: 'music', tier: 'freemium' },
  // The other streaming services, the shops that are also players, the radio and the record shops.
  { id: 'deezer', name: 'Deezer', url: 'https://www.deezer.com/', kind: 'music', tier: 'freemium' },
  { id: 'qobuz', name: 'Qobuz', url: 'https://www.qobuz.com/', kind: 'music', tier: 'premium' },
  { id: 'bandcamp', name: 'Bandcamp', url: 'https://bandcamp.com/', kind: 'music', tier: 'freemium' },
  { id: 'audiomack', name: 'Audiomack', url: 'https://audiomack.com/', kind: 'music', tier: 'freemium' },
  { id: 'mixcloud', name: 'Mixcloud', url: 'https://www.mixcloud.com/', kind: 'music', tier: 'freemium' },
  { id: 'lastfm', name: 'Last.fm', url: 'https://www.last.fm/', kind: 'music', tier: 'free' },
  { id: 'vevo', name: 'Vevo', url: 'https://www.vevo.com/', kind: 'music', tier: 'free' },
  { id: 'napster', name: 'Napster', url: 'https://www.napster.com/', kind: 'music', tier: 'premium' },
  { id: 'iheartradio', name: 'iHeartRadio', url: 'https://www.iheart.com/', kind: 'music', tier: 'free' },
  { id: 'audacy', name: 'Audacy', url: 'https://www.audacy.com/', kind: 'music', tier: 'free' },
  { id: 'tunein', name: 'TuneIn', url: 'https://tunein.com/', kind: 'music', tier: 'freemium' },
  { id: 'somafm', name: 'SomaFM', url: 'https://somafm.com/', kind: 'music', tier: 'free' },
  { id: 'radio-garden', name: 'Radio Garden', url: 'https://radio.garden/', kind: 'music', tier: 'free' },
  { id: 'nts-radio', name: 'NTS Radio', url: 'https://www.nts.live/', kind: 'music', tier: 'free' },
  { id: 'jamendo', name: 'Jamendo', url: 'https://www.jamendo.com/', kind: 'music', tier: 'freemium' },
  { id: 'free-music-archive', name: 'Free Music Archive', url: 'https://freemusicarchive.org/', kind: 'music', tier: 'free' },
  { id: 'jiosaavn', name: 'JioSaavn', url: 'https://www.jiosaavn.com/', kind: 'music', tier: 'freemium' },
  { id: 'anghami', name: 'Anghami', url: 'https://www.anghami.com/', kind: 'music', tier: 'freemium' },
  { id: 'kkbox', name: 'KKBOX', url: 'https://www.kkbox.com/', kind: 'music', tier: 'freemium' },
  { id: 'boomplay', name: 'Boomplay', url: 'https://www.boomplay.com/', kind: 'music', tier: 'freemium' },
  // Social: the networks and the web messengers people keep open all day. Mastodon, Lemmy and
  // Nextcloud below are the addresses a client can open without choosing a server first; any
  // instance can be added by hand if that is the one in use.
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/', kind: 'social', tier: 'free' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/', kind: 'social', tier: 'free' },
  { id: 'x', name: 'X', url: 'https://x.com/', kind: 'social', tier: 'freemium' },
  { id: 'threads', name: 'Threads', url: 'https://www.threads.net/', kind: 'social', tier: 'free' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/', kind: 'social', tier: 'free' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com/', kind: 'social', tier: 'freemium' },
  { id: 'bluesky', name: 'Bluesky', url: 'https://bsky.app/', kind: 'social', tier: 'free' },
  { id: 'mastodon', name: 'Mastodon', url: 'https://mastodon.social/', kind: 'social', tier: 'free' },
  { id: 'lemmy', name: 'Lemmy', url: 'https://lemmy.world/', kind: 'social', tier: 'free' },
  { id: 'tumblr', name: 'Tumblr', url: 'https://www.tumblr.com/', kind: 'social', tier: 'free' },
  { id: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/', kind: 'social', tier: 'freemium' },
  { id: 'pinterest', name: 'Pinterest', url: 'https://www.pinterest.com/', kind: 'social', tier: 'free' },
  { id: 'snapchat', name: 'Snapchat', url: 'https://web.snapchat.com/', kind: 'social', tier: 'freemium' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/app', kind: 'social', tier: 'freemium' },
  { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/', kind: 'social', tier: 'freemium' },
  { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/', kind: 'social', tier: 'free' },
  { id: 'messenger', name: 'Messenger', url: 'https://www.messenger.com/', kind: 'social', tier: 'free' },
  { id: 'vk', name: 'VK', url: 'https://vk.com/', kind: 'social', tier: 'free' },
  { id: 'nextdoor', name: 'Nextdoor', url: 'https://nextdoor.com/', kind: 'social', tier: 'free' },
  { id: 'truth-social', name: 'Truth Social', url: 'https://truthsocial.com/', kind: 'social', tier: 'free' },
  // Cloud: the free tiers and the paid drives, in one chip.
  { id: 'google-drive', name: 'Google Drive', url: 'https://drive.google.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'onedrive', name: 'OneDrive', url: 'https://onedrive.live.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'dropbox', name: 'Dropbox', url: 'https://www.dropbox.com/home', kind: 'cloud', tier: 'freemium' },
  { id: 'icloud-drive', name: 'iCloud Drive', url: 'https://www.icloud.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'box', name: 'Box', url: 'https://app.box.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'mega', name: 'MEGA', url: 'https://mega.nz/', kind: 'cloud', tier: 'freemium' },
  { id: 'pcloud', name: 'pCloud', url: 'https://my.pcloud.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'proton-drive', name: 'Proton Drive', url: 'https://drive.proton.me/', kind: 'cloud', tier: 'freemium' },
  { id: 'sync', name: 'Sync', url: 'https://www.sync.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'icedrive', name: 'Icedrive', url: 'https://icedrive.net/', kind: 'cloud', tier: 'freemium' },
  { id: 'tresorit', name: 'Tresorit', url: 'https://web.tresorit.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'filen', name: 'Filen', url: 'https://app.filen.io/', kind: 'cloud', tier: 'freemium' },
  { id: 'koofr', name: 'Koofr', url: 'https://koofr.eu/', kind: 'cloud', tier: 'freemium' },
  { id: 'degoo', name: 'Degoo', url: 'https://app.degoo.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'mediafire', name: 'MediaFire', url: 'https://www.mediafire.com/', kind: 'cloud', tier: 'freemium' },
  { id: '4shared', name: '4shared', url: 'https://www.4shared.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'yandex-disk', name: 'Yandex Disk', url: 'https://disk.yandex.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'jottacloud', name: 'Jottacloud', url: 'https://www.jottacloud.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'opendrive', name: 'OpenDrive', url: 'https://www.opendrive.com/', kind: 'cloud', tier: 'freemium' },
  { id: 'nextcloud', name: 'Nextcloud', url: 'https://try.nextcloud.com/', kind: 'cloud', tier: 'free' },
  // Books: the catalogues and free libraries, then the shops that sell them.
  { id: 'goodreads', name: 'Goodreads', url: 'https://www.goodreads.com/', kind: 'books', tier: 'free' },
  { id: 'open-library', name: 'Open Library', url: 'https://openlibrary.org/', kind: 'books', tier: 'free' },
  { id: 'gutenberg', name: 'Project Gutenberg', url: 'https://www.gutenberg.org/', kind: 'books', tier: 'free' },
  { id: 'standard-ebooks', name: 'Standard Ebooks', url: 'https://standardebooks.org/', kind: 'books', tier: 'free' },
  { id: 'archive-org', name: 'Internet Archive', url: 'https://archive.org/', kind: 'books', tier: 'free' },
  { id: 'libby', name: 'Libby', url: 'https://libbyapp.com/', kind: 'books', tier: 'free' },
  { id: 'royal-road', name: 'Royal Road', url: 'https://www.royalroad.com/', kind: 'books', tier: 'free' },
  { id: 'storygraph', name: 'StoryGraph', url: 'https://app.thestorygraph.com/', kind: 'books', tier: 'free' },
  { id: 'google-play-books', name: 'Google Play Books', url: 'https://play.google.com/store/books', kind: 'books', tier: 'freemium' },
  { id: 'kobo', name: 'Kobo', url: 'https://www.kobo.com/', kind: 'books', tier: 'freemium' },
  { id: 'wattpad', name: 'Wattpad', url: 'https://www.wattpad.com/', kind: 'books', tier: 'freemium' },
  { id: 'kindle', name: 'Kindle', url: 'https://read.amazon.com/', kind: 'books', tier: 'premium' },
  { id: 'apple-books', name: 'Apple Books', url: 'https://books.apple.com/', kind: 'books', tier: 'premium' },
  { id: 'audible', name: 'Audible', url: 'https://www.audible.com/', kind: 'books', tier: 'premium' },
  // The rest of the three shelves, harvested from FMHY: see electron/fmhy-sites.js.
  ...FMHY_SITES,
  // The anime, manga and novel index from TheIndex.moe, harvested into electron/index-sites.js. Its
  // Adult rows live here too, since build() drops those while the parental section is shut.
  ...INDEX_SITES,
  // The sites in r/Piracy's megathread, harvested into electron/megathread-sites.js. They are free
  // and none of their sections are Adult, so they need no gate of their own.
  ...MEGATHREAD_SITES,
]

/**
 * Whether the Entertainment tab's Adult chip is open: it needs a PIN set in Settings → Family and
 * the switch there off. While it is shut, those sites are left out of the list rather than drawn and
 * hidden behind a chip that is not there.
 */
async function xratedOpen() {
  try {
    const state = await parental.state()
    // The switch allows the section; the session unlock is what actually opens it. Keeping the
    // sites out of the list while locked means a stale page cannot show them from memory either.
    return Boolean(state.pinSet && !state.hidden && state.unlocked)
  } catch {
    return false
  }
}

// The shipped web applications: the Applications tab's Web chip. These are the services people use a
// browser for all day — mail, documents, boards, editors, AI assistants — each opened in its own app
// window. They are not written to the site store either, and they cannot be removed.
const DEFAULT_WEB_APPS = [
  // Mail, calendar and the office suites.
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/' },
  { id: 'google-calendar', name: 'Google Calendar', url: 'https://calendar.google.com/' },
  { id: 'google-docs', name: 'Google Docs', url: 'https://docs.google.com/' },
  { id: 'google-sheets', name: 'Google Sheets', url: 'https://sheets.google.com/' },
  { id: 'google-slides', name: 'Google Slides', url: 'https://slides.google.com/' },
  { id: 'google-keep', name: 'Google Keep', url: 'https://keep.google.com/' },
  { id: 'google-maps', name: 'Google Maps', url: 'https://www.google.com/maps' },
  { id: 'google-translate', name: 'Google Translate', url: 'https://translate.google.com/' },
  { id: 'google-meet', name: 'Google Meet', url: 'https://meet.google.com/' },
  { id: 'outlook', name: 'Outlook', url: 'https://outlook.live.com/mail/' },
  { id: 'office', name: 'Microsoft 365', url: 'https://www.office.com/' },
  { id: 'teams', name: 'Microsoft Teams', url: 'https://teams.microsoft.com/' },
  { id: 'proton-mail', name: 'Proton Mail', url: 'https://mail.proton.me/' },
  { id: 'fastmail', name: 'Fastmail', url: 'https://app.fastmail.com/' },
  { id: 'zoho', name: 'Zoho', url: 'https://www.zoho.com/' },
  { id: 'calendly', name: 'Calendly', url: 'https://calendly.com/' },
  // Talking to people, and keeping track of what they asked for.
  { id: 'slack', name: 'Slack', url: 'https://app.slack.com/client' },
  { id: 'zoom', name: 'Zoom', url: 'https://app.zoom.us/wc' },
  { id: 'notion', name: 'Notion', url: 'https://www.notion.so/' },
  { id: 'trello', name: 'Trello', url: 'https://trello.com/' },
  { id: 'asana', name: 'Asana', url: 'https://app.asana.com/' },
  { id: 'clickup', name: 'ClickUp', url: 'https://app.clickup.com/' },
  { id: 'todoist', name: 'Todoist', url: 'https://app.todoist.com/' },
  { id: 'evernote', name: 'Evernote', url: 'https://www.evernote.com/client/web' },
  { id: 'simplenote', name: 'Simplenote', url: 'https://simplenote.com/' },
  { id: 'miro', name: 'Miro', url: 'https://miro.com/app/' },
  { id: 'airtable', name: 'Airtable', url: 'https://airtable.com/' },
  { id: 'coda', name: 'Coda', url: 'https://coda.io/' },
  { id: 'monday', name: 'monday.com', url: 'https://monday.com/' },
  { id: 'basecamp', name: 'Basecamp', url: 'https://basecamp.com/' },
  { id: 'linear', name: 'Linear', url: 'https://linear.app/' },
  // Drawing, editing and looking things up.
  { id: 'figma', name: 'Figma', url: 'https://www.figma.com/' },
  { id: 'canva', name: 'Canva', url: 'https://www.canva.com/' },
  { id: 'photopea', name: 'Photopea', url: 'https://www.photopea.com/' },
  { id: 'excalidraw', name: 'Excalidraw', url: 'https://excalidraw.com/' },
  { id: 'pixlr', name: 'Pixlr', url: 'https://pixlr.com/' },
  { id: 'bandlab', name: 'BandLab', url: 'https://www.bandlab.com/' },
  { id: 'openstreetmap', name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/' },
  { id: 'feedly', name: 'Feedly', url: 'https://feedly.com/' },
  // Code, hosting and the developer sites.
  { id: 'github', name: 'GitHub', url: 'https://github.com/' },
  { id: 'gitlab', name: 'GitLab', url: 'https://gitlab.com/' },
  { id: 'stackoverflow', name: 'Stack Overflow', url: 'https://stackoverflow.com/' },
  { id: 'npm', name: 'npm', url: 'https://www.npmjs.com/' },
  { id: 'replit', name: 'Replit', url: 'https://replit.com/' },
  { id: 'codesandbox', name: 'CodeSandbox', url: 'https://codesandbox.io/' },
  { id: 'codepen', name: 'CodePen', url: 'https://codepen.io/' },
  { id: 'vercel', name: 'Vercel', url: 'https://vercel.com/' },
  { id: 'netlify', name: 'Netlify', url: 'https://app.netlify.com/' },
  { id: 'cloudflare', name: 'Cloudflare', url: 'https://dash.cloudflare.com/' },
  // The assistants.
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/' },
  { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/' },
  { id: 'copilot', name: 'Copilot', url: 'https://copilot.microsoft.com/' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
  { id: 'grok', name: 'Grok', url: 'https://grok.com/' },
  { id: 'huggingface', name: 'Hugging Face', url: 'https://huggingface.co/' },
  // Learning, and the small tools.
  { id: 'khan-academy', name: 'Khan Academy', url: 'https://www.khanacademy.org/' },
  { id: 'duolingo', name: 'Duolingo', url: 'https://www.duolingo.com/' },
  { id: 'coursera', name: 'Coursera', url: 'https://www.coursera.org/' },
  { id: 'speedtest', name: 'Speedtest', url: 'https://www.speedtest.net/' },
  { id: 'wetransfer', name: 'WeTransfer', url: 'https://wetransfer.com/' },
]

// The Adult sites are built-ins too, not entries in the site store: they cannot be edited or
// removed, and while the parental section is shut they are dropped from the list before the page
// ever sees them, addresses included.
// The Shopping sites are built-ins too: the shops the Shopping tab draws, filed by the kind of shop
// each one is. They are never part of the site store, so they cannot be edited or removed.
const DEFAULT_WEBSITES = [...CORE_WEBSITES, ...SHOPPING_SITES, ...XRATED_SITES]

// The Hubs shelves: the harvest checked into the repo, or the newer one NetStar Shell fetched for itself
// (electron/fmhy-live.js). A live row for a host the launcher already ships by hand is left out, so
// the same site is never drawn twice; the hand-picked rows stay, since they carry the mark and the
// tier someone chose for them.
function defaultWebsites() {
  const live = fmhyLive.sites()
  if (!live || !live.length) return DEFAULT_WEBSITES
  const picked = DEFAULT_WEBSITES.filter((entry) => !String(entry.id).startsWith('fmhy-'))
  const shipped = new Set(picked.map((entry) => hostOf(entry.url)))
  return [...picked, ...live.filter((row) => !shipped.has(hostOf(row.url)))]
}

// Everything NetStar Shell ships as a tile, whichever tab it lives on: the Entertainment sites and the web
// applications. Addresses are matched against all of them, so none can be added twice or edited away.
function builtins() {
  return [...defaultWebsites(), ...DEFAULT_WEB_APPS]
}

function builtInId(entry) {
  return `builtin:${entry.id}`
}

function canonicalUrl(value) {
  const parsed = new URL(String(value))
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/'
  return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ''}${pathname}${parsed.search}${parsed.hash}`
}

function sameUrl(a, b) {
  try {
    return canonicalUrl(a) === canonicalUrl(b)
  } catch {
    return String(a) === String(b)
  }
}

function isDefaultUrl(url) {
  return builtins().some((entry) => sameUrl(entry.url, url))
}

// A custom icon is kept as the same data URL the tile already uses. Larger pictures are rejected
// rather than letting one tile bloat the store.
function cleanIcon(value) {
  const icon = String(value || '')
  if (!icon || icon.length > 500000) return ''
  return /^data:image\/(?:png|jpe?g|webp|gif|bmp|x-icon|vnd\.microsoft\.icon);base64,/i.test(icon) ? icon : ''
}

function storePath() {
  return path.join(app.getPath('userData'), 'apps.json')
}

// Only websites live in the store. Older stores may still hold program entries; they are
// read past, so an upgrade loses nothing and the launcher stays web-only.
function isSite(entry) {
  return Boolean(
    entry &&
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.url === 'string' &&
      entry.url.length > 0,
  )
}

// Keep only the fields a site needs; older stores also carried a browser choice, which is gone.
// A site is either an Entertainment website or a web application from the Applications tab. Older
// entries carry no section, and they are entertainment websites.

// The Applications tab files every tile under one category, the way Adult files its sites by sort.
// The shipped web applications are filed here by id; a web application added by hand carries the
// category it was added with. The list also lives in src/desktop/desktop.js, which draws the strip.
const APP_CATEGORIES = new Set([
  'work', 'communication', 'media', 'creative', 'development', 'ai', 'learning', 'utilities', 'internet', 'other',
])

function cleanAppCategory(value) {
  const category = String(value || '').trim().toLowerCase()
  return APP_CATEGORIES.has(category) ? category : 'other'
}

// Where each shipped web application belongs. Anything not named here, and anything added by hand
// without a category, is Other.
const WEB_APP_CATEGORY = {
  'google-calendar': 'work',
  'google-docs': 'work',
  'google-sheets': 'work',
  'google-slides': 'work',
  'google-keep': 'work',
  office: 'work',
  zoho: 'work',
  calendly: 'work',
  notion: 'work',
  trello: 'work',
  asana: 'work',
  clickup: 'work',
  todoist: 'work',
  evernote: 'work',
  simplenote: 'work',
  miro: 'work',
  airtable: 'work',
  coda: 'work',
  monday: 'work',
  basecamp: 'work',
  linear: 'work',
  gmail: 'communication',
  outlook: 'communication',
  'proton-mail': 'communication',
  fastmail: 'communication',
  'google-meet': 'communication',
  teams: 'communication',
  slack: 'communication',
  zoom: 'communication',
  figma: 'creative',
  canva: 'creative',
  photopea: 'creative',
  excalidraw: 'creative',
  pixlr: 'creative',
  bandlab: 'creative',
  github: 'development',
  gitlab: 'development',
  stackoverflow: 'development',
  npm: 'development',
  replit: 'development',
  codesandbox: 'development',
  codepen: 'development',
  vercel: 'development',
  netlify: 'development',
  cloudflare: 'development',
  chatgpt: 'ai',
  claude: 'ai',
  gemini: 'ai',
  perplexity: 'ai',
  copilot: 'ai',
  deepseek: 'ai',
  grok: 'ai',
  huggingface: 'ai',
  'khan-academy': 'learning',
  duolingo: 'learning',
  coursera: 'learning',
  'google-maps': 'utilities',
  'google-translate': 'utilities',
  openstreetmap: 'utilities',
  feedly: 'utilities',
  speedtest: 'utilities',
  wetransfer: 'utilities',
}

// What a site is inside its kind. Only Adult is split this far — tubes, boorus, studios and the
// rest — but the field is read for every site so the store's shape does not change with the kind.
// A site with nothing recorded reads as "other", which is a tab of its own, so a hand-added site is
// never left somewhere no tab can reach.
const SITE_TYPES = new Set([
  'tube', 'studio', 'cam', 'ai', 'leak', 'chat', 'vr', 'hookup', 'booru', 'board',
  'hentai', 'korean', 'fetish', 'furry', 'doujin', 'interactive', 'audio', 'books', 'other',
  // The Shopping sites are filed by the kind of shop: the tab's chips and the menu's Category row
  // are these words.
  'marketplaces', 'electronics', 'computers', 'fashion', 'home', 'beauty', 'groceries',
  'music', 'outdoors', 'hobbies', 'deals', 'gifts',
  'weird', 'alternative', 'spiritual', 'occult',
])

function cleanType(value) {
  const type = String(value || '').trim().toLowerCase()
  return SITE_TYPES.has(type) ? type : ''
}

// User-added sites and web applications read A to Z in the store, so a new one lands in its
// alphabetical place everywhere the list is read.
function sortEntries(entries) {
  return entries.sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }),
  )
}

function siteEntry(entry) {
  const section = entry.section === 'apps' ? 'apps' : 'web'
  return {
    id: entry.id,
    name: entry.name,
    url: entry.url,
    icon: cleanIcon(entry.icon),
    section,
    // Only web applications are filed by category; the Entertainment tab keeps its own Adult
    // sorts. A web application with none is Other, so it is always somewhere on the tab.
    category: section === 'apps' ? cleanAppCategory(entry.category) : '',
    kind: cleanKind(entry.kind),
    tier: cleanTier(entry.tier),
    type: cleanType(entry.type),
  }
}

// The store used to be a bare array of entries; anything older is read as entries, so an
// existing list keeps working.
async function getStore() {
  if (store) return store
  try {
    const parsed = await readJson(storePath(), null)
    const entries = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed && parsed.entries)
        ? parsed.entries
        : []
    const normalized = entries.filter(isSite).map(siteEntry)
    // An older store may already hold a site that is now one of NetStar Shell's defaults. The default
    // tile wins, so the duplicate is dropped instead of appearing in both grids.
    const kept = sortEntries(normalized.filter((entry) => !isDefaultUrl(entry.url)))
    // A valid JSON store can still be null (or a primitive); hasOwnProperty would throw on null.
    const hadDefaultBrowser =
      Boolean(parsed) &&
      !Array.isArray(parsed) &&
      typeof parsed === 'object' &&
      Object.prototype.hasOwnProperty.call(parsed, 'defaultBrowser')
    store = { entries: kept }
    if (hadDefaultBrowser || JSON.stringify(entries) !== JSON.stringify(kept)) {
      // Drop old browser fields and the former defaultBrowser setting when the store is opened.
      try {
        await saveStore()
      } catch {
        // the cleaned in-memory store still works for this session
      }
    }
  } catch {
    store = { entries: [] }
  }
  return store
}

async function saveStore() {
  await writeJson(storePath(), { entries: store.entries })
  cache = null
}

function spawnDetached(file, args) {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' })
  child.unref()
}

/** Asks for the missing icons; the icon worker fetches them a few at a time. */
function refreshIcons(urls) {
  for (const url of urls) favicons.refresh(url)
}

async function build() {
  // The list NetStar Shell fetched for itself, if there is one, before the shelves are put together.
  await fmhyLive.load()
  const current = await getStore()
  // Every site gets its own icon, kept as a data URL: the launcher draws it on the tile and the
  // bar draws it on the site's window button instead of the browser's icon. This list is never held
  // up by the network: icons that are cached go out with it, and the rest are fetched behind it.
  await favicons.load()
  // The logos kept in the site-icons folder, pulled down on the first launch. They win over a fetched
  // favicon: they are the full-size art, so a tile and a bar button draw them sharp.
  await siteIcons.load()
  // While the parental gate is shut, the Adult sites are not part of the list at all: they are not
  // drawn, and their addresses never reach the page.
  const open = await xratedOpen()
  const allowed = (entry) => open || cleanKind(entry.kind) !== 'xrated'
  const defaults = defaultWebsites().filter(allowed).map((entry) => ({
    id: builtInId(entry),
    name: entry.name,
    url: entry.url,
    builtin: true,
    kind: cleanKind(entry.kind),
    // What the site is, inside the kind: 'tube', 'booru', 'studio' and the rest. Empty for the kinds
    // that are not split any further.
    tier: cleanTier(entry.tier),
    type: entry.type || '',
    // A shipped mark wins, then the site's favicon, and a site with neither still gets its
    // initial, so every tile has artwork.
    icon:
      shippedIcon(entry.id) ||
      siteIcons.peek(entry.url) ||
      favicons.peek(entry.url) ||
      favicons.letter(entry.url, entry.name),
  }))
  const listed = (entries) =>
    entries
      .filter(allowed)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        url: entry.url,
        kind: cleanKind(entry.kind),
        type: cleanType(entry.type),
        category: entry.section === 'apps' ? cleanAppCategory(entry.category) : '',
        tier: cleanTier(entry.tier),
        icon: entry.icon || siteIcons.peek(entry.url) || favicons.peek(entry.url) || favicons.letter(entry.url, entry.name),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  // The Applications tab keeps its own web applications, apart from the Entertainment websites: the
  // shipped ones and whatever was added by hand, in one alphabetical run.
  const webApps = [
    ...DEFAULT_WEB_APPS.map((entry) => ({
      id: builtInId(entry),
      name: entry.name,
      url: entry.url,
      builtin: true,
      section: 'apps',
      category: cleanAppCategory(WEB_APP_CATEGORY[entry.id]),
      icon:
        shippedIcon(entry.id) ||
        siteIcons.peek(entry.url) ||
        favicons.peek(entry.url) ||
        favicons.letter(entry.url, entry.name),
    })),
    ...listed(current.entries.filter((entry) => entry.section === 'apps')).map((entry) => ({
      ...entry,
      section: 'apps',
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  const added = listed(current.entries.filter((entry) => entry.section !== 'apps'))
  // Behind the list, a few at a time: there are over a hundred shipped sites now, and asking for
  // every icon at once floods the network and rewrites the icon cache that many times in a row.
  refreshIcons([...builtins(), ...current.entries].map((entry) => entry.url))
  // The sections the harvest found travel with the sites, labels and all: the page builds its sorts from
  // them rather than keeping a second copy of the section names.
  // A newer list from the wiki brings its own section names, so the sorts travel with it.
  return {
    sites: [...defaults, ...added, ...webApps],
    defaults,
    added,
    webApps,
    gate: open,
    sorts: fmhyLive.sorts() || FMHY_SORTS,
    built: Date.now(),
  }
}

// Icons arrive after the list has been handed over; whoever is showing the sites is told when one
// does, so a tile or a bar button can fill in without being reloaded.
const iconListeners = new Set()

function onIcons(callback) {
  iconListeners.add(callback)
}

// The Hubs rows can change without a restart (see electron/fmhy-live.js): the list is built again and
// handed over, so the page draws the shelves the launcher actually has.
const siteListeners = new Set()

function onSitesReload(callback) {
  siteListeners.add(callback)
}

async function reloadSites() {
  cache = null
  const payload = await getSites()
  for (const callback of siteListeners) {
    try {
      callback(payload)
    } catch {
      // a listener that throws must not stop the others
    }
  }
  return payload
}

// A logo arriving from the folder, or a favicon from the network, changes the icons in the list: it
// is built again and handed to whoever is drawing the sites, so tiles and bar buttons fill in.
async function announceIcons() {
  cache = null
  let payload
  try {
    payload = await getSites()
  } catch {
    return
  }
  for (const callback of iconListeners) {
    try {
      callback(payload)
    } catch {
      // a listener that throws must not stop the others
    }
  }
}

favicons.onChange(announceIcons)
siteIcons.onChange(announceIcons)

async function getSites() {
  // The parental gate decides whether the Adult sites are in the list at all, so a change to it
  // rebuilds rather than handing back the list built while it was open.
  const gate = await xratedOpen()
  if (!cache || cache.gate !== gate) cache = await build()
  return cache
}

async function launch(id) {
  const current = await getStore()
  const builtIn = builtins().find((item) => builtInId(item) === id)
  const entry = builtIn || current.entries.find((item) => item.id === id)
  if (!entry) return { ok: false, error: 'Website not found' }
  return launchUrl(entry.url)
}

/**
 * Opens an address in a Brave app window. There is no fallback browser: Brave is required. The Games
 * tab's web games come through here too, so "open a web app" has one definition in the launcher.
 *
 * --app= gives the page with no browser chrome, and the window is brought up full screen the way
 * every other window NetStar Shell opens is: a page is never left floating.
 */
async function launchUrl(url) {
  const file = bravePath()
  if (!file) return { ok: false, error: 'Brave Browser is required for web apps.' }
  return launchAndMaximize(async () => {
    spawnDetached(file, [`--app=${url}`])
    return { ok: true }
  })
}

// The hosts on the Adult lists: the shelf's own sites and games, plus the two community lists. A site
// from one of those lists belongs on the Adult shelf. Filed under another kind it would sit outside
// the PIN, which is the one thing that shelf promises.
let adultHosts = null

function adultList() {
  if (!adultHosts) adultHosts = new Set(adultProxy.blockedHosts())
  return adultHosts
}

function adultHost(hostname) {
  return adultProxy.isBlocked(String(hostname || '').toLowerCase(), adultList())
}

async function addSite(input) {
  const current = await getStore()
  const raw = String((input && input.url) || '').trim()
  if (!raw) return { ok: false, error: 'Enter a web address.' }

  let parsed
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return { ok: false, error: 'That is not a web address.' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only web addresses can be added.' }
  }

  const name = String((input && input.name) || '').trim() || parsed.hostname.replace(/^www\./, '')
  const section = input && input.section === 'apps' ? 'apps' : 'web'
  const kind = cleanKind(input && input.kind)
  if (kind === 'xrated' && !(await xratedOpen())) {
    return { ok: false, error: 'The Adult section is closed on this PC.' }
  }
  // An adult site goes on the Adult shelf or nowhere: under another kind it would be drawn outside
  // the PIN.
  if (kind !== 'xrated' && adultHost(parsed.hostname)) {
    return { ok: false, error: 'That is an adult site, so it can only be added in the Adult section.' }
  }
  const normalized = parsed.toString()
  const already = current.entries.some((entry) => sameUrl(entry.url, normalized)) || isDefaultUrl(normalized)
  if (already) return { ok: false, error: 'That website is already here.' }

  current.entries.push({
    id: randomUUID(),
    url: normalized,
    name,
    section,
    // A web application keeps the category it was added under; a website has none.
    category: section === 'apps' ? cleanAppCategory(input && input.category) : '',
    kind,
    // A site added by hand is free until it is known otherwise; there is no cost to choose at add
    // time, so nothing is claimed about it.
    tier: cleanTier(input && input.tier),
    // A site added to Adult keeps the sort of site it was added as, so it lands in that tab.
    type: cleanType(input && input.type),
  })
  sortEntries(current.entries)
  await saveStore()
  return { ok: true, ...(await getSites()) }
}

async function editSite(id, input) {
  if (builtins().some((entry) => builtInId(entry) === id)) {
    return { ok: false, error: 'Default websites are permanent.' }
  }
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === id)
  if (!entry) return { ok: false, error: 'That website is not here.' }

  const raw = String((input && input.url) || '').trim()
  if (!raw) return { ok: false, error: 'Enter a web address.' }
  let parsed
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return { ok: false, error: 'That is not a web address.' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only web addresses can be added.' }
  }

  const normalized = parsed.toString()
  const already =
    isDefaultUrl(normalized) ||
    current.entries.some((item) => item.id !== id && sameUrl(item.url, normalized))
  if (already) return { ok: false, error: 'That website is already here.' }
  // The same rule as adding one: an adult address may not be moved out of the Adult shelf.
  const wantedKind = input && input.kind !== undefined ? cleanKind(input.kind) : entry.kind
  if (wantedKind !== 'xrated' && adultHost(parsed.hostname)) {
    return { ok: false, error: 'That is an adult site, so it can only be listed in the Adult section.' }
  }

  entry.name = String((input && input.name) || '').trim() || entry.name
  entry.url = normalized
  // A site can be moved to another Entertainment chip, which is how the sites that were here before
  // the chips existed leave Video. Adult is only allowed while its section is open.
  if (input && input.kind !== undefined) {
    const kind = cleanKind(input.kind)
    if (kind === 'xrated' && !(await xratedOpen())) {
      return { ok: false, error: 'The Adult section is closed on this PC.' }
    }
    entry.kind = kind
  }
  // The sort of site can be changed on its own, which is how a site filed under the wrong tab moves
  // out of it.
  if (input && Object.prototype.hasOwnProperty.call(input, 'type')) entry.type = cleanType(input.type)
  // A web application can be moved between categories; a website has none.
  if (entry.section === 'apps' && input && Object.prototype.hasOwnProperty.call(input, 'category')) {
    entry.category = cleanAppCategory(input.category)
  }
  if (input && Object.prototype.hasOwnProperty.call(input, 'icon')) entry.icon = cleanIcon(input.icon)
  sortEntries(current.entries)
  await saveStore()
  return { ok: true, ...(await getSites()) }
}

async function removeSite(id) {
  if (builtins().some((entry) => builtInId(entry) === id)) {
    return { ok: false, error: 'Default websites are permanent.' }
  }
  const current = await getStore()
  const remaining = current.entries.filter((entry) => entry.id !== id)
  if (remaining.length === current.entries.length) return { ok: false, error: 'That website is not here.' }
  current.entries = remaining
  await saveStore()
  return { ok: true, ...(await getSites()) }
}

module.exports = {
  getSites,
  onIcons,
  onSitesReload,
  reloadSites,
  launch,
  launchUrl,
  addSite,
  editSite,
  removeSite,
}
