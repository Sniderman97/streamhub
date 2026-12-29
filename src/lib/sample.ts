import type { LibraryEntry, MediaType, ServiceId, Title } from '../types';
import { type ExternalIds, watchUrl } from './services';
import { thumbnail } from './youtube';

/**
 * A small built-in catalog so the hub works before a TMDB key is added.
 *
 * Keys are real TMDB ids, service ids come from Wikidata (looked up 2026-12-29), and trailers
 * are the official YouTube uploads — so the links and hover previews here are real. What is
 * NOT live is the selection itself: it's a fixed list, and a title may have left a service.
 */

type Row = [
  key: `${MediaType}:${number}`,
  name: string,
  year: number,
  service: ServiceId,
  /** Space-separated hub genre ids. */
  genres: string,
  ids: ExternalIds,
  trailer: string,
  overview: string,
  seasons?: number[],
];

const ROWS: Row[] = [
  ['tv:66732', 'Stranger Things', 2016, 'netflix', 'scifi horror drama', { P1874: '80057281' }, 'b9EkMc79ZSU',
    'A boy vanishes in a small Indiana town, and his friends uncover secret experiments and a girl with strange powers.', [8, 9, 8, 9, 8]],
  ['tv:119051', 'Wednesday', 2022, 'netflix', 'comedy mystery scifi', { P1874: '81231974' }, 'Di310WS8zLk',
    'Wednesday Addams investigates a string of murders while making enemies, and a few friends, at Nevermore Academy.', [8, 8]],
  ['tv:93405', 'Squid Game', 2021, 'netflix', 'thriller drama action', { P1874: '81040344' }, 'oqxAJKy0ii4',
    "Hundreds of cash-strapped players accept an invitation to compete in children's games with deadly stakes.", [9, 7, 6]],
  ['tv:87739', "The Queen's Gambit", 2020, 'netflix', 'drama', { P1874: '80234304' }, 'oZn3qSgmLqI',
    'An orphaned chess prodigy fights addiction on her way to the top of the game in the 1960s.', [7]],
  ['movie:661374', 'Glass Onion: A Knives Out Mystery', 2022, 'netflix', 'mystery comedy thriller', { P1874: '81458416' }, 'gj5ibYSz8C0',
    "Detective Benoit Blanc travels to a tech billionaire's Greek island, where a murder-mystery party turns real."],

  ['tv:136315', 'The Bear', 2022, 'hulu', 'comedy drama', { P6467: '05eb6a8e-90ed-4947-8c0b-e6536cbddd5f' }, 'gBmkI4jlaIo',
    "A fine-dining chef comes home to Chicago to run his family's chaotic sandwich shop.", [8, 10, 10, 10]],
  ['tv:107113', 'Only Murders in the Building', 2021, 'hulu', 'comedy mystery', { P6467: 'ef31c7e1-cd0f-4e07-848d-1cbfedb50ddf' }, 'JRgyBaTulbs',
    'Three true-crime-obsessed neighbours start a podcast when a death rocks their Upper West Side building.', [10, 10, 10, 10, 10]],
  ['tv:126308', 'Shōgun', 2024, 'hulu', 'drama action', { P6467: '5422a5f9-e4f1-475e-9217-65e8249388d0' }, 'yAN5uspO_hk',
    'A shipwrecked English pilot becomes a pawn, then a player, in a power struggle in feudal Japan.', [10]],
  ['movie:587792', 'Palm Springs', 2020, 'hulu', 'comedy romance scifi', { P6466: 'f70dfd4d-dbfb-46b8-abb3-136c841bba11' }, 'CpBLtXduh_k',
    'Two wedding guests get stuck living the same desert day over and over.'],

  ['tv:82856', 'The Mandalorian', 2019, 'disney', 'scifi action', { P13902: 'entity-422f6dcc-226f-44e7-98d4-22de69b31cf3' }, 'aOC8E8z_ifw',
    'A lone bounty hunter in the outer reaches of the galaxy ends up protecting a mysterious child.', [8, 8, 8]],
  ['tv:83867', 'Andor', 2022, 'disney', 'scifi drama thriller', { P13902: 'entity-faba988a-a9f5-45f2-a074-0775a7d6f67a' }, 'cKOegEuCcfw',
    'A thief is drawn into the early rebellion against the Empire, years before Rogue One.', [12, 12]],
  ['tv:84958', 'Loki', 2021, 'disney', 'scifi action', { P13902: 'entity-8f8c5cbb-e5ba-4285-9e2c-86abcac9fd50' }, 'nW948Va-l10',
    'The God of Mischief is hauled in by the bureaucrats who police the timeline.', [6, 6]],
  ['movie:568124', 'Encanto', 2021, 'disney', 'animation family comedy', { P13902: 'entity-328b0ec7-6e50-4ead-aa7f-c8bb92e6f08a' }, 'CaimKeDcudo',
    'In a magical house in the mountains of Colombia, the only family member without a gift may be its last hope.'],
  ['movie:508442', 'Soul', 2020, 'disney', 'animation family comedy', { P13902: 'entity-02a00d44-4607-4866-862f-9d260a8dbdca' }, 'xOsLIiBStEs',
    'A jazz musician on the brink of his big break finds himself separated from his body.'],

  ['tv:76479', 'The Boys', 2019, 'prime', 'action scifi comedy', { P8055: 'B07QQQ52B3' }, 'M1bhOaLV4FU',
    'A group of vigilantes takes on corrupt, corporate-owned superheroes.', [8, 8, 8, 8, 8]],
  ['tv:106379', 'Fallout', 2024, 'prime', 'scifi action', { P8055: 'B0CN4HV16N' }, '0kQ8i2FpRDk',
    'Two centuries after the bombs fell, a vault dweller steps out into a bizarre and brutal wasteland.', [8, 8]],
  ['tv:108978', 'Reacher', 2022, 'prime', 'action thriller mystery', { P14440: '0RTZ57DQ6PBHH29UN5JS7U7CW4' }, 'GSycMV-_Csw',
    'A drifting ex-military policeman keeps walking into conspiracies that need dismantling.', [8, 8, 8]],

  ['tv:100088', 'The Last of Us', 2023, 'hbomax', 'horror drama scifi', { P8298: 'show/93ba22b1-833e-47ba-ae94-8ee7b9eefa9a' }, 'uLtkt8BonwM',
    'A hardened survivor escorts a teenage girl across a ruined America.', [9, 7]],
  ['tv:94997', 'House of the Dragon', 2022, 'hbomax', 'scifi drama action', {}, 'DotnJ7tTA34',
    'House Targaryen tears itself apart over the Iron Throne, two centuries before Game of Thrones.', [10, 8]],

  ['tv:95396', 'Severance', 2022, 'appletv', 'thriller scifi mystery drama', { P9751: 'umc.cmc.1srk2goyh2q2zdxcx605w8vtx' }, 'xEQP4VVuyrY',
    'Office workers whose work and personal memories have been surgically split start asking questions.', [9, 10]],
  ['tv:97546', 'Ted Lasso', 2020, 'appletv', 'comedy drama', { P9751: 'umc.cmc.vtoh0mn0xn7t3c643xqonfzy' }, '3u7EIiohs6U',
    'An American football coach is hired to manage an English soccer club, despite knowing nothing about the sport.', [10, 12, 12]],
  ['tv:95480', 'Slow Horses', 2022, 'appletv', 'thriller drama mystery', { P9751: 'umc.cmc.2szz3fdt71tl1ulnbp8utgq5o' }, 'O9ZJChzPn0U',
    "MI5's washed-out agents, dumped in a dead-end department, keep stumbling into real cases.", [6, 6, 6, 6, 6]],

  ['tv:103516', 'Star Trek: Strange New Worlds', 2022, 'paramount', 'scifi action', {}, 'XL4iCAB6MFo',
    'Captain Pike, Spock and Number One explore new worlds aboard the Enterprise.', [10, 10, 10]],
  ['tv:120998', 'Poker Face', 2023, 'peacock', 'mystery comedy', { P11815: 'stream-tv/poker-face' }, '4x2NzusLAqk',
    'A woman who can always tell when someone is lying solves a new murder at every stop on the road.', [10, 12]],

  ['tv:209867', "Frieren: Beyond Journey's End", 2023, 'crunchyroll', 'animation scifi drama', { P11330: 'GG5H5XQX4' }, 'Iwr1aLEDpe4',
    "An elf mage outlives the heroes she travelled with and sets out to understand the people she's lost.", [28]],
  ['tv:127532', 'Solo Leveling', 2024, 'crunchyroll', 'animation action scifi', { P11330: 'GDKHZEJ0K' }, 'YvGSK8mIlt8',
    "The world's weakest monster hunter gains the unique ability to level up without limit.", [12, 13]],
  ['tv:95479', 'Jujutsu Kaisen', 2020, 'crunchyroll', 'animation action horror', { P11330: 'GRDV0019R' }, 'pkKu9hLT-t8',
    'A high-schooler swallows a cursed finger and enrols in a secret school for sorcerers.', [24, 23]],
  ['tv:37854', 'One Piece', 1999, 'crunchyroll', 'animation action comedy', { P11330: 'GRMG8ZQZR' }, '1KMcoJBMWE4',
    'Monkey D. Luffy and his crew sail the Grand Line in search of the ultimate treasure.'],
  ['tv:85937', 'Demon Slayer: Kimetsu no Yaiba', 2019, 'crunchyroll', 'animation action scifi', { P11330: 'GY5P48XEY' }, 'VQGCKyvzIM4',
    'After demons slaughter his family, a boy becomes a demon slayer to cure his sister.'],
  ['tv:120089', 'Spy × Family', 2022, 'crunchyroll', 'animation comedy action', { P11330: 'G4PH0WXVJ' }, 'ofXigq9aIpo',
    'A spy, an assassin and a telepath pose as a family, each hiding their secret from the others.', [25, 12]],
];

export const SAMPLE_TITLES: Title[] = ROWS.map(
  ([key, name, year, serviceId, genres, ids, trailer, overview, seasons], index) => {
    const [mediaType, id] = key.split(':') as [MediaType, string];
    const link = watchUrl(serviceId, { name, mediaType }, ids, 'US');
    return {
      key,
      tmdbId: Number(id),
      mediaType,
      name,
      year,
      overview,
      image: thumbnail(trailer),
      heroImage: `https://i.ytimg.com/vi/${trailer}/maxresdefault.jpg`,
      popularity: ROWS.length - index,
      genres: genres.split(' '),
      services: [serviceId],
      seasons,
      links: { [serviceId]: link.url },
      trailer,
    };
  },
);

const byKey = new Map(SAMPLE_TITLES.map((t) => [t.key, t]));

export function sampleTitle(key: string): Title | undefined {
  return byKey.get(key);
}

/** Example "continue watching" / watchlist entries shown on first run. */
export function sampleLibrary(now = Date.now()): Record<string, LibraryEntry> {
  const seed = (key: string, status: LibraryEntry['status'], season: number, episode: number, age: number): LibraryEntry => ({
    title: byKey.get(key)!,
    status,
    season,
    episode,
    sample: true,
    addedAt: now - age,
    updatedAt: now - age,
  });
  const entries = [
    seed('tv:95396', 'watching', 2, 4, 1_000),
    seed('tv:136315', 'watching', 3, 2, 2_000),
    seed('tv:209867', 'watching', 1, 12, 3_000),
    seed('tv:83867', 'watchlist', 1, 1, 4_000),
    seed('movie:661374', 'watchlist', 1, 1, 5_000),
  ];
  return Object.fromEntries(entries.map((e) => [e.title.key, e]));
}
