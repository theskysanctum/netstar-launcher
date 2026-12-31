'use strict'

// The sites in r/Piracy's megathread (https://rentry.co/5sahc), taken from the pages it links to.
// The megathread is a community list, kept by the subreddit's moderators and edited as sites come
// and go; it hosts nothing itself.
//
// Only its anime, movies and TV, books and music pages were read, and on each only the sections that
// point at a site. The sort is the type the FMHY harvest gives the same shelf, so these tiles sit
// beside FMHY rows rather than in Other. Every row is free: the megathread lists sites that are
// watched, read or downloaded without paying.
//
// Every id is prefixed mt- so these can be told apart from the shipped few, and nothing here is
// fetched at build time: the list is the harvest, checked into the repo.
//
// Regenerate with npm run megathread (scripts/megathread-harvest.js). Edits made here by hand are
// lost to it.
//
// 113 sites: Video 57, Music 32, Books 24.

module.exports = [
  // Video — 57
  // anime-streaming — 11
  { id: 'mt-tokyoinsider-com', name: 'Tokyo Insider', url: 'https://www.tokyoinsider.com/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-hi10anime-com', name: 'Hi10 Anime', url: 'https://hi10anime.com/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-miruro-tv', name: 'Miruro', url: 'https://www.miruro.tv/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-animenosub-to', name: 'AnimeNoSub', url: 'https://animenosub.to/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-flixer-su', name: 'Flixer', url: 'https://flixer.su/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-wcofun-org', name: 'WcoFun', url: 'https://wcofun.org/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-animexin-vip', name: 'AnimeXin', url: 'https://animexin.vip/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-subsplease-org', name: 'SubsPlease', url: 'https://subsplease.org/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-drevosindex-com', name: 'Drevos Index', url: 'https://drevosindex.com/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-erai-raws-info', name: 'Erai-raws', url: 'https://www.erai-raws.info/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  { id: 'mt-share-acgnx-se', name: 'Project AcgnX', url: 'https://share.acgnx.se/', kind: 'video', type: 'anime-streaming', tier: 'free' },
  // live-tv — 1
  { id: 'mt-v1-gostreameast-link', name: 'StreamEast', url: 'https://v1.gostreameast.link/', kind: 'video', type: 'live-tv', tier: 'free' },
  // video-streaming — 11
  { id: 'mt-worldscinema-org', name: 'Cinema of the World', url: 'https://worldscinema.org/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-pahe-ink', name: 'Pahe', url: 'https://pahe.ink/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-psarips-is', name: 'PSArips', url: 'https://psarips.is/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-free-movies-to', name: 'the movie channel', url: 'https://free-movies.to/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-1tamilmv-fi', name: 'TamilMV', url: 'https://1tamilmv.fi/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-1vegamovies-cc', name: 'Vegamovies', url: 'https://1vegamovies.cc/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-eztvx-to', name: 'EZTV', url: 'https://eztvx.to/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-1337x-to', name: '1337x Movies', url: 'https://1337x.to/movie-library/1/', kind: 'video', type: 'video-streaming', tier: 'free' },
  { id: 'mt-yts-pw', name: 'YTS', url: 'https://yts.pw/', kind: 'video', type: 'video-streaming', tier: 'free' },
  // drama-streaming — 4
  { id: 'mt-asiaflix-in', name: 'Asiaflix', url: 'https://asiaflix.in/', kind: 'video', type: 'drama-streaming', tier: 'free' },
  { id: 'mt-kisskh-co', name: 'kisskh', url: 'https://kisskh.co/', kind: 'video', type: 'drama-streaming', tier: 'free' },
  { id: 'mt-dramaday-me', name: 'Dramaday', url: 'https://dramaday.me/', kind: 'video', type: 'drama-streaming', tier: 'free' },
  { id: 'mt-mkvdrama-org', name: 'MkvDrama', url: 'https://mkvdrama.org/', kind: 'video', type: 'drama-streaming', tier: 'free' },
  // stream-aggregators — 30
  { id: 'mt-hydrahd-io', name: 'HydraHD', url: 'https://hydrahd.io/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-shiopa-com', name: 'Shiopa', url: 'https://shiopa.com/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-watch-spencerdevs-xyz', name: 'SpenFlix', url: 'https://watch.spencerdevs.xyz/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-321movies-co-uk', name: '321Movies', url: 'https://321movies.co.uk/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-7reels-cc', name: '7reels', url: 'https://7reels.cc/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-apexmovies-net', name: 'ApexMovies', url: 'https://apexmovies.net/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-cinejoy-to', name: 'Cinejoy', url: 'https://cinejoy.to/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-cine-su', name: 'Cinesu', url: 'https://cine.su/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-cinezo-net', name: 'Cinezo', url: 'https://cinezo.net/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-cornclick-com', name: 'CornClick', url: 'https://cornclick.com/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-dashflix-top', name: 'Dashflix', url: 'https://dashflix.top/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-donkey-to', name: 'Donkey', url: 'https://donkey.to/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-duafile-com', name: 'Duafile', url: 'https://duafile.com/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-filmex-to', name: 'Filmex', url: 'https://filmex.to/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-flickystream-mov', name: 'FlickyStream', url: 'https://flickystream.mov/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-flystream-pk', name: 'Fly Stream', url: 'https://flystream.pk/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-huzske-com', name: 'Huzske', url: 'https://huzske.com/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-latestmovies-net', name: 'LatestMovies', url: 'https://latestmovies.net/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-m-zone-org', name: 'M-Zone', url: 'https://m-zone.org/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-mapple-tv', name: 'Mapple', url: 'https://mapple.tv/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-movish-to', name: 'Movish', url: 'https://movish.to/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-musicbrainz-tech', name: 'MusicBrainz.Tech', url: 'https://musicbrainz.tech/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-redflix-one', name: 'Redflix', url: 'https://redflix.one/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-screenopps-com', name: 'Screenopps', url: 'https://screenopps.com/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-uniquestream-net', name: 'UniqueStream', url: 'https://uniquestream.net/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-vivarium-su', name: 'Vivarium', url: 'https://vivarium.su/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-vidplay-top', name: 'VidPlay', url: 'https://vidplay.top/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-yesmovies-ag', name: 'YesMovies', url: 'https://yesmovies.ag/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  { id: 'mt-yoyomovies-net', name: 'YoYoMovies', url: 'https://yoyomovies.net/', kind: 'video', type: 'stream-aggregators', tier: 'free' },
  // Music — 32
  // download-sites — 31
  // streaming-sites — 1
  { id: 'mt-madnessbeat-club', name: 'MadnessBeat', url: 'https://madnessbeat.club/', kind: 'music', type: 'streaming-sites', tier: 'free' },
  // Books — 24
  // light-novels — 1
  { id: 'mt-novelbuddy-com', name: 'NovelBuddy', url: 'https://novelbuddy.com/', kind: 'books', type: 'light-novels', tier: 'free' },
  // downloading — 15
  // pdf-search — 2
  // streaming — 6
  { id: 'mt-appaudiobooks-com', name: 'AppAudioBooks', url: 'https://appaudiobooks.com/', kind: 'books', type: 'streaming', tier: 'free' },
  { id: 'mt-bigaudiobooks-com', name: 'Big AudioBooks', url: 'https://bigaudiobooks.com/', kind: 'books', type: 'streaming', tier: 'free' },
  { id: 'mt-digitalbook-io', name: 'Digitalbook', url: 'https://www.digitalbook.io/', kind: 'books', type: 'streaming', tier: 'free' },
  { id: 'mt-fulllengthaudiobooks-net', name: 'FullLengthAudiobooks', url: 'http://fulllengthaudiobooks.net/', kind: 'books', type: 'streaming', tier: 'free' },
  { id: 'mt-goldenaudiobook-com', name: 'GoldenAudiobook', url: 'https://goldenaudiobook.com/', kind: 'books', type: 'streaming', tier: 'free' },
  { id: 'mt-hdaudiobooks-com', name: 'HD Audio Books', url: 'https://hdaudiobooks.com/', kind: 'books', type: 'streaming', tier: 'free' },
]
