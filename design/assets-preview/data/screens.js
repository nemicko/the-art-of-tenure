// Screens data for design/assets-preview/screens.html (owner: screens agent).
// Scene layouts only: rooms copied from design/rooms/rooms.json, figure and shot
// positions in tile coordinates (x right, y down the map; tile centre = n + 0.5),
// HUD values and texts. Models come from the other data files at render time.
window.TenureAssets = window.TenureAssets || {};
TenureAssets.screens = {
  // RELEASE-ID: one build of the game and its source revision (example value).
  version: 'v0.1.0+96da664',

  rooms: {
    // design/rooms/rooms.json room 2 variant a: the lecture hall demo room.
    '2a': {
      number: 2, variant: 'a', name: 'Lecture hall',
      idea: 'Rows of seats with a centre aisle; the stage is open ground.',
      tiles: [
        '######################',
        '#....................#',
        '#.....c..c..c..g..T..#',
        '#.....c..c..c........#',
        '#.....c..c..c.....g..#',
        '#.....c..c..c..g.....#',
        '#A...................#',
        'E....................X',
        'E..A............g..g.X',
        '#A...................#',
        '#.....c..c..c........#',
        '#.....c..c..c.....g..#',
        '#.....c..c..c..g.....#',
        '#.....c..c..c.....g..#',
        '#....................#',
        '######################'
      ]
    },
    // design/rooms/rooms.json room 5 variant a: the final room.
    '5a': {
      number: 5, variant: 'a', name: 'Server room',
      idea: 'Server in the centre, four racks as cover against the rings.',
      tiles: [
        '########################',
        '#......................#',
        '#......................#',
        '#...................g..#',
        '#......................#',
        '#.....cc........cc.....#',
        '#.....cc........cc.....#',
        '#......................#',
        '#A.....................#',
        'E..........SS..........#',
        'E..A.......SS..........#',
        '#A.....................#',
        '#......................#',
        '#.....cc........cc.....#',
        '#.....cc........cc.....#',
        '#......................#',
        '#...................g..#',
        '#......................#',
        '#......................#',
        '########################'
      ]
    }
  },

  // The three Allies are labelled "Ally 1" to "Ally 3" (FEEDBACK); the type comes
  // from data/characters.js when present. Never real people (SATIRE).
  allies: [
    { id: 'ally-1', name: 'Ally 1', type: 'lab coat' },
    { id: 'ally-2', name: 'Ally 2', type: 'cardigan and books' },
    { id: 'ally-3', name: 'Ally 3', type: 'lecturer with laptop' }
  ],

  scenes: {
    fight: {
      room: '2a', clock: '8:12', health: 82, roomsCleared: 1,
      weapons: [{ id: 'red-pen', held: true }, null],
      player: { x: 8.4, y: 7.6, face: 3, weapon: 'red-pen' },
      allies: [
        { ally: 0, x: 5.6, y: 6.4, face: 3, hp: 60 },
        { ally: 1, x: 4.6, y: 9.3, face: 3, hp: 60 },
        { ally: 2, x: 3.3, y: 7.9, face: 3, hp: 52 }
      ],
      enemies: [
        { kind: 'grunt', x: 13.4, y: 6.9, face: 1, hp: 20, max: 20 },
        { kind: 'grunt', x: 15.3, y: 9.4, face: 1, hp: 12, max: 20, hit: true },
        { kind: 'grunt', x: 13.5, y: 4.4, face: 1, hp: 20, max: 20 },
        { kind: 'drone', x: 17.5, y: 3.4, face: 1, hp: 30, max: 30, say: 'Dein Essay ist zu 97 % originell!' },
        { kind: 'drone', x: 18.4, y: 11.5, face: 1, hp: 18, max: 30 }
      ],
      props: [{ kind: 'chest', x: 18, y: 2 }],
      // Shots fly from -> to; t is the phase (0..1) of the still frame.
      shots: [
        { kind: 'red-pen', from: [8.9, 7.5], to: [13.4, 6.9], t: 0.35 },
        { kind: 'red-pen', from: [8.9, 7.5], to: [13.4, 6.9], t: 0.8 },
        { kind: 'ally', from: [5.9, 6.3], to: [13.5, 4.4], t: 0.55 },
        { kind: 'ally', from: [4.9, 9.2], to: [15.3, 9.4], t: 0.7 },
        { kind: 'ally', from: [3.6, 7.8], to: [13.4, 6.9], t: 0.25 },
        { kind: 'drone', from: [17.3, 3.6], to: [8.4, 7.6], t: 0.45 },
        { kind: 'drone', from: [18.2, 11.4], to: [8.4, 7.6], t: 0.7 }
      ],
      status: 'Besiege alle Gegner, dann öffnet der Ausgang',
      legend: ['move', 'aim', 'fire']
    },

    tell: {
      // 3a: the 1.0 s tell of Sabotage weapon-jam. The Impostor (ally 1) and one
      // genuine Ally (ally 2, FALSE-TELL) glitch; the warning is red (THREAT-RED).
      room: '2a', mirror: true, clock: '6:41', health: 64, roomsCleared: 1,
      weapons: [{ id: 'chalk-shotgun', held: true }, { id: 'red-pen' }],
      player: { x: 9.6, y: 8.3, face: 3, weapon: 'chalk-shotgun' },
      allies: [
        { ally: 0, x: 6.4, y: 7.3, face: 3, hp: 60 },
        { ally: 1, x: 7.4, y: 9.6, face: 3, hp: 56, glitch: true },
        { ally: 2, x: 4.8, y: 8.6, face: 3, hp: 60, glitch: true }
      ],
      enemies: [
        { kind: 'grunt', x: 14.4, y: 8.2, face: 1, hp: 20, max: 20 },
        { kind: 'grunt', x: 15.6, y: 11.5, face: 1, hp: 20, max: 20 },
        { kind: 'drone', x: 18.4, y: 5.4, face: 1, hp: 30, max: 30, say: 'Peer Review fertig: angenommen.' }
      ],
      props: [{ kind: 'chest', x: 18, y: 13, open: true }],
      shots: [
        { kind: 'drone', from: [18.2, 5.6], to: [9.6, 8.3], t: 0.5 },
        { kind: 'chalk-shotgun', from: [10.1, 8.3], to: [14.4, 8.0], t: 0.4 },
        { kind: 'chalk-shotgun', from: [10.1, 8.3], to: [14.2, 8.9], t: 0.45 },
        { kind: 'ally', from: [6.7, 7.2], to: [14.4, 8.2], t: 0.6 }
      ],
      warning: { kind: 'tell', icon: 'jam', text: 'SABOTAGE: WAFFE', sub: 'FIRMWARE-UPDATE STEHT AN' },
      status: 'Zwei Kollegen glitchen gleichzeitig',
      alert: true,
      legend: ['move', 'aim', 'fire', 'accuse', 'switch']
    },

    jam: {
      // 3b: right after the tell. The held weapon is jammed (lasting state in amber),
      // the repair minigame is open; the glitch has stopped.
      room: '2a', mirror: true, clock: '6:39', health: 58, roomsCleared: 1,
      weapons: [{ id: 'chalk-shotgun', held: true, jammed: true }, { id: 'red-pen' }],
      player: { x: 9.6, y: 8.3, face: 3, weapon: 'chalk-shotgun' },
      allies: [
        { ally: 0, x: 6.6, y: 7.1, face: 3, hp: 60 },
        { ally: 1, x: 7.6, y: 9.8, face: 3, hp: 56 },
        { ally: 2, x: 5.0, y: 8.4, face: 3, hp: 60 }
      ],
      enemies: [
        { kind: 'grunt', x: 12.6, y: 8.3, face: 1, hp: 20, max: 20 },
        { kind: 'grunt', x: 14.4, y: 10.8, face: 1, hp: 20, max: 20 },
        { kind: 'drone', x: 17.9, y: 5.8, face: 1, hp: 30, max: 30 }
      ],
      props: [{ kind: 'chest', x: 18, y: 13, open: true }],
      shots: [
        { kind: 'drone', from: [17.7, 6.0], to: [9.6, 8.3], t: 0.3 },
        { kind: 'ally', from: [6.9, 7.0], to: [12.6, 8.3], t: 0.5 },
        { kind: 'ally', from: [7.9, 9.7], to: [14.4, 10.8], t: 0.35 }
      ],
      warning: { kind: 'jam', icon: 'jam', text: 'WAFFE BLOCKIERT', sub: 'LEERTASTE: REPARIEREN · Q UND E GESPERRT' },
      repair: { way: 'minigame', hits: 1, hitsRequired: 3, green: [0.5, 0.75], marker: 0.62, wait: 0.25, mash: 0.4 },
      status: 'Waffe blockiert: die Auto-Grader kommen weiter',
      alert: true,
      legend: ['move', 'aim', 'fire', 'accuse', 'switch', 'repair'],
      disabled: ['switch', 'fire', 'move']
    },

    server: {
      room: '5a', clock: '2:31', health: 58, roomsCleared: 4,
      weapons: [{ id: 'chalk-shotgun', held: true }, { id: 'citation-gun' }],
      player: { x: 6.5, y: 9.6, face: 3, weapon: 'chalk-shotgun' },
      allies: [
        { ally: 0, x: 3.6, y: 8.4, face: 3, hp: 44 },
        { ally: 2, x: 4.2, y: 11.3, face: 3, hp: 60 }
      ],
      destroyedAllies: [1],
      server: { x: 11, y: 9, hp: 640, max: 1500, say: 'Liebe Kollegin, lieber Kollege, Ihre Stelle wurde optimiert. Freundliche Grüße, Ihr Server' },
      enemies: [
        { kind: 'drone', x: 19.5, y: 4.0, face: 1, hp: 30, max: 30 },
        { kind: 'drone', x: 19.8, y: 15.6, face: 1, hp: 30, max: 30 }
      ],
      ring: { x: 12, y: 10, radius: 2.6, shots: 8 },
      shots: [
        { kind: 'chalk-shotgun', from: [7.0, 9.6], to: [11.0, 9.4], t: 0.5 },
        { kind: 'chalk-shotgun', from: [7.0, 9.6], to: [11.2, 10.4], t: 0.45 },
        { kind: 'ally', from: [3.9, 8.3], to: [11, 9.6], t: 0.5 },
        { kind: 'drone', from: [19.3, 4.2], to: [6.5, 9.6], t: 0.4 }
      ],
      // Event feed (FEEDBACK: log-out lines, signal amber, bottom left of the play field).
      feed: ['Ally 2 hat das Spiel verlassen', 'Ally 2 war der Imposter'],
      status: 'Der Server hat zwei Drohnen gerufen',
      alert: true,
      legend: ['move', 'aim', 'fire', 'accuse', 'switch']
    }
  },

  outcomes: {
    win: {
      room: '5a', outcome: 'win', title: 'Tenure erteilt',
      reason: 'Du hast den Server zerstört.',
      time: '7:29', roomsCleared: 5, roomsTotal: 5,
      impostor: 1, impostorEnd: 'exposed', alliesLost: 0,
      server: { x: 11, y: 9, down: true },
      player: { x: 9.2, y: 9.8, face: 3, weapon: 'chalk-shotgun' },
      allies: [{ ally: 0, x: 7.4, y: 8.6, face: 3, hp: 30 }, { ally: 2, x: 8.0, y: 11.6, face: 3, hp: 52 }],
      enemies: [],
      // Timeline for the reveal (seconds of round time). Genuine glitches every
      // falseTellIntervalSeconds are generated by the page; these are the rest.
      seconds: 449,
      events: [
        { t: 62, kind: 'room', n: 1 }, { t: 158, kind: 'room', n: 2 }, { t: 271, kind: 'room', n: 3 }, { t: 372, kind: 'room', n: 4 },
        { t: 96, kind: 'sabotage', id: 'weapon-jam', falseAlly: 2 },
        { t: 205, kind: 'sabotage', id: 'exit-lock', falseAlly: 0 },
        { t: 298, kind: 'sabotage', id: 'back-shot', falseAlly: 2, cancelled: true },
        { t: 341, kind: 'sabotage', id: 'weapon-jam', falseAlly: 0 },
        { t: 352, kind: 'exposed', ally: 1 },
        { t: 449, kind: 'end', text: 'Server zerstört' }
      ]
    },
    loss: {
      room: '2a', outcome: 'loss', title: 'Vertrag nicht verlängert',
      reason: 'Deine Gesundheit fiel im Lecture hall auf null.',
      time: '4:56', roomsCleared: 1, roomsTotal: 5,
      impostor: 2, impostorEnd: 'undetected', alliesLost: 1,
      feed: ['Ally 1 hat das Spiel verlassen', 'Du hast das Spiel verlassen'],
      player: { x: 9.4, y: 8.1, face: 3, weapon: 'red-pen', down: true },
      allies: [{ ally: 1, x: 6.6, y: 7.1, face: 3, hp: 22 }, { ally: 2, x: 5.2, y: 9.4, face: 3, hp: 60 }],
      seconds: 296,
      events: [
        { t: 71, kind: 'room', n: 1 },
        { t: 118, kind: 'sabotage', id: 'weapon-jam', falseAlly: 0 },
        { t: 182, kind: 'sabotage', id: 'exit-lock', falseAlly: 1 },
        { t: 214, kind: 'wrong', ally: 0 },
        { t: 255, kind: 'sabotage', id: 'weapon-jam', falseAlly: 1 },
        { t: 296, kind: 'end', text: 'Gesundheit null' }
      ],
      enemies: [
        { kind: 'grunt', x: 11.0, y: 7.6, face: 1, hp: 20, max: 20 },
        { kind: 'grunt', x: 10.8, y: 9.0, face: 1, hp: 20, max: 20 },
        { kind: 'drone', x: 15.4, y: 6.2, face: 1, hp: 30, max: 30 }
      ]
    }
  },

  start: {
    premise: 'Die Universität hat eine KI eingestellt, die ihre Lehrenden ersetzen soll. Schalte den Server ab und beobachte deine Kollegen: Einer von ihnen ist nicht, wer er zu sein scheint.',
    alias: 'chalkdust'
  },

  // Record Result rows (tenure.results), ordered by RESULT-RANK at render time.
  leaderboard: [
    { alias: 'chalkdust', outcome: 'win', roundSeconds: 449.0, roomsCleared: 5, genuineAlliesDestroyed: 0, impostorEnd: 'exposed', seed: '7f3a91c2', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 11:04' },
    { alias: 'OfficeHoursOnly', outcome: 'win', roundSeconds: 431.6, roomsCleared: 5, genuineAlliesDestroyed: 1, impostorEnd: 'exposed', seed: '02bd44e1', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 10:41' },
    { alias: 'dr_overtime', outcome: 'win', roundSeconds: 512.0, roomsCleared: 5, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'c0ffee12', generatorVersion: 3, version: 'v0.1.0+8e100a8', submittedAt: '2026-12-01 17:12' },
    { alias: 'tenure.track', outcome: 'win', roundSeconds: 588.4, roomsCleared: 5, genuineAlliesDestroyed: 2, impostorEnd: 'wronglyAccused', seed: '9a7712fe', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 09:55' },
    { alias: 'PostdocPanic', outcome: 'loss', lossReason: 'timeLimit', roundSeconds: 600.0, roomsCleared: 4, genuineAlliesDestroyed: 1, impostorEnd: 'undetected', seed: '4e5d6c7b', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 10:18' },
    { alias: 'grading-at-3am', outcome: 'loss', lossReason: 'health', roundSeconds: 377.9, roomsCleared: 3, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: '1b2c3d4e', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 11:20' },
    { alias: 'ref2_says_no', outcome: 'loss', lossReason: 'health', roundSeconds: 296.3, roomsCleared: 1, genuineAlliesDestroyed: 2, impostorEnd: 'wronglyAccused', seed: 'deadbe4f', generatorVersion: 3, version: 'v0.1.0+8e100a8', submittedAt: '2026-12-01 16:47' },
    { alias: 'SabbaticalSoon', outcome: 'loss', lossReason: 'health', roundSeconds: 141.0, roomsCleared: 0, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: '55aa55aa', generatorVersion: 3, version: 'v0.1.0+96da664', submittedAt: '2026-12-02 08:30' }
  ]
};
