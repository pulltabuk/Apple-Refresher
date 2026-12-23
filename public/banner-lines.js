// Lines written for each product's banner, offered in admin's Banner tab
// (loaded there only) to choose from. Each is true of the product by Apple
// Sunset's own notes, stands alone under the product's name, and stays
// true with time: no "days ago", no "this year", and a price only as
// what it launched at. 110 characters at most. A product with none here
// is offered lines from its own notes instead (FactsKit.bannerNoteLines).
(function (root) {
  const LINES = {
    'airpods-5': [
      'Noise cancellation, without the silicone tips.',
      'They turn the volume down the moment you start talking.',
      'Noise cancelling now comes as standard on the entry-level AirPods.',
      'A rare Apple price drop: noise cancellation for less than on the AirPods 4.',
    ],
    'airpods-max-2': [
      'Nod or shake your head to answer Siri.',
      'They went on sale on Apple’s 50th birthday. Apple never mentioned it.',
      'Same look, new chip: the first change of brain since 2020.',
      'Up to one and a half times the noise cancellation of the originals, says Apple.',
    ],
    'airpods-pro-3': [
      'The first AirPods that can read your heart rate.',
      'They can translate a conversation while you’re having it.',
      'Twice the noise cancellation of the pair before, says Apple.',
      'With the Fitness app, they recognise more than 50 kinds of workout.',
    ],
    'airtag-2nd-generation': [
      'Lost your keys? Precision Finding now works from up to 50% further away.',
      'Same little white disc. Louder voice, longer reach.',
      'Track down a lost bag from your Apple Watch, no iPhone in hand.',
      'Missing luggage? Share where it is with any of 50-plus partner airlines.',
    ],
    'apple-homeview': [
      'A screen that knows who’s looking at it.',
      'Walk closer and it shows you more.',
      'It recognises up to six faces, and gives each one their own screen.',
      'It listens out for the smoke alarm, and lets you know if it goes off.',
    ],
    'apple-pencil-pro': [
      'Give it a squeeze and your tools appear.',
      'Roll it in your fingers and the brush turns with it.',
      'The first Apple Pencil you can find when it’s down the back of the sofa.',
      'Squeeze it, roll it, tap it: this is the Pencil that taps you back.',
    ],
    'apple-pencil-usb-c': [
      'The Pencil that works with every USB-C iPad.',
      'Slide back the cap and there’s a USB-C port hiding inside.',
      'Great for notes and sketches. For serious drawing, look at the Pro.',
      'All the accuracy, none of the frills.',
    ],
    'apple-tv-4k-4th-generation': [
      'Talk to your TV without hunting for the remote.',
      'Add four HomePod mini 2 speakers and you have surround sound.',
      'Ask it what to watch, in your own words.',
      'Lost the remote? A recent iPhone can walk you right to it.',
    ],
    'apple-watch-se-3': [
      'Apple’s cheapest watch finally has a screen that stays on.',
      'Fifteen minutes on the charger, about eight more hours on your wrist.',
      'Three years in the waiting, and it caught up on almost everything.',
      'Sleep score, wrist temperature, always-on screen: no longer just for the dearer ones.',
    ],
    'apple-watch-series-12': [
      'It checks your heart rate every five seconds.',
      'Wake up to a score that says how ready you are for the day.',
      'Ceramic is back, after almost six years away.',
      'Fifteen minutes of charging, about twelve more hours of watch.',
    ],
    'apple-watch-ultra-4': [
      'Up to fifty hours away from the charger.',
      'Built to dive to 40 metres. Also tells the time.',
      'Four generations in, and Apple still hasn’t touched the shape.',
      'It checks your heart every five seconds, then tells you how recovered you are.',
    ],
    'homepod-2nd-generation': [
      'Apple dropped the big HomePod, then brought it back two years later.',
      'It listens to the room, then tunes itself to fit.',
      'Ask it how warm the room is. It knows.',
      'It can hear a smoke alarm and warn your phone.',
    ],
    'homepod-mini-2': [
      'It glows in time with your music, in the colours of the album cover.',
      'Just 3.3 inches tall, and it lights up to the beat.',
      'Announced six years to the day after the first one.',
      'Four of these and the new Apple TV 4K make surround sound.',
    ],
    'siri-remote-4th-generation': [
      'Lost down the sofa again? Make it play a sound.',
      'The remote that can tell you where it’s hiding.',
      'Got an Apple TV from 2015 onwards? This works with it.',
      'The cheap way to teach an old Apple TV a new trick.',
    ],
    'vision-pro-m5': [
      'Kinder on your face, and quicker at almost everything.',
      'Tiring to wear, people said. So Apple rebuilt the strap.',
      'One strap, one dial, and small weights at the back to balance it.',
      'About half an hour more battery than the first one.',
    ],
    'imac-m6': [
      'Same iMac outside. Up to five times faster at AI inside, says Apple.',
      'The price looks like a rise. It isn’t one.',
      'Apple skipped the M5 iMac altogether, then came back with this.',
      'Still the Mac that comes in seven colours.',
    ],
    'ipad-a16': [
      'Blue, pink, yellow or silver: the iPad that doesn’t take itself too seriously.',
      'The everyday iPad, with twice the storage it used to start with.',
      'No Apple Intelligence here. Just an iPad, being an iPad.',
      'The eleventh go at the iPad that started it all.',
    ],
    'ipad-air-m4': [
      'A Mac’s chip in a tablet 6.1mm thin.',
      'Same shape since 2020. More than twice as quick as the M1 version, says Apple.',
      'Half as much memory again as the one before.',
      'Everything new is on the inside.',
    ],
    'ipad-mini-a20-pro': [
      'No speaker holes. The screen itself makes the sound.',
      'Bigger screen, smaller body.',
      'The first iPad mini with an OLED screen.',
      'The little iPad that no longer minds a splash.',
    ],
    'ipad-pro-m5': [
      'The bigger one is the thinner one. Really.',
      'At 5.1mm for the 13-inch, no Apple product had ever been thinner.',
      'Half charged in about 30 minutes, with the right charger.',
      'Up to three and a half times faster at AI than the one before, says Apple.',
    ],
    'iphone-16': [
      'The iPhone that refuses to retire.',
      'Newer iPhones came along. Apple kept selling this one anyway.',
      'It has a button just for the camera.',
      'The first standard iPhone to run Apple Intelligence.',
    ],
    'iphone-17e': [
      'The cheap iPhone stopped being an old iPhone.',
      'The budget iPhone finally gets MagSafe.',
      'The same generation of chip as iPhones that cost twice as much.',
      'One camera, one notch, and a much smaller bill.',
    ],
    'iphone-18-pro': [
      'The first iPhone with a lens that opens and closes like a proper camera’s.',
      'It can help prove your photo isn’t a fake.',
      'Runs as long as the bigger iPhone 17 Pro Max did, says Apple.',
      'The smaller Pro can now hold 2TB too.',
    ],
    'iphone-18-pro-max': [
      'Up to 30 hours of video on one charge.',
      'Same cameras as the smaller Pro. The extra buys you size and stamina.',
      '6.9 inches of screen, and the battery to match.',
      'Its lens opens and closes like a proper camera’s.',
    ],
    'iphone-air': [
      'The iPhone that went on a diet and kept the Pro chip.',
      'Thinner even than the iPhone 6.',
      '165 grams, one camera, no SIM tray anywhere in the world.',
      'So thin there was only room for one camera.',
    ],
    'iphone-duo': [
      'The first iPhone that folds.',
      'Closed, it’s a phone. Open, it’s nearly an iPad mini.',
      'Touch ID is back, in a place it has never been.',
      'More than 100 parts in the hinge, and magnets to hold it shut.',
      'There’s a second camera hiding under the screen.',
    ],
    'mac-mini-2026': [
      'Apple’s first 2-nanometre Mac chip, in a box five inches square.',
      'Five inches square. Twelve cores. No fuss.',
      'Nothing new to look at. Everything new inside.',
      'The fastest chip there is for a single task, Apple claims, in its smallest desktop.',
    ],
    'mac-studio-2026': [
      'A small aluminium box for very big jobs.',
      'The Ultra can drive up to eight screens at once.',
      'Up to 4.3 times faster at AI than the one before, says Apple.',
      'It can be ordered with 512GB of memory. Memory, not storage.',
    ],
    'macbook-air-m5': [
      'No fan, no noise, up to 18 hours of battery.',
      'Completely silent, whatever you throw at it.',
      'A new one every March, three years running.',
      'Starts with twice the storage of the one before.',
    ],
    'macbook-neo': [
      'The first Mac to run on an iPhone chip.',
      'Blush, Citrus, Indigo or Silver: a MacBook with some personality.',
      'Apple’s cheapest MacBook, in colours you’ll actually notice.',
      'What if an iPhone 16 Pro had a proper keyboard?',
    ],
    'macbook-pro-14-inch-m6': [
      'One charge could take you right round the clock.',
      'Half an hour on charge, half a battery back.',
      'The longest battery life Apple had ever offered in a Mac: up to 24 hours.',
      'Starts with a full 1TB of storage.',
    ],
    'macbook-pro-with-proled-xdr-display': [
      'The first Mac you can reach out and touch.',
      'The glowing Apple logo is back.',
      'The notch is gone.',
      'Two OLED panels stacked into one, as bright on a spreadsheet as on a film.',
    ],
    'studio-display-2026': [
      'Apple left it alone for four years. Then this.',
      'Its camera keeps you in the picture, even when you move.',
      'One camera shows your face and what’s on your desk.',
      'Six speakers and deeper bass, from a monitor.',
    ],
    'studio-display-xdr': [
      'The stand for the old one cost $999. This one comes with it.',
      'It launched $1,700 cheaper than the monitor it replaced.',
      '2,304 dimming zones, so black really looks black.',
      'It refreshes 120 times a second, double the standard Studio Display.',
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = LINES;
  else root.BANNER_LINES = LINES;
})(typeof window !== 'undefined' ? window : this);
