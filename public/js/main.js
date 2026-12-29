// 1. Hero: swap the chainsaw sharpener image and the setup video with a fade, scale and slide.
// 2. Header: slide the logo and menu row down (with a shadow) when it sticks to the top. The contact bar stays behind.
//    Hero entrance: the text rises line by line, the product slides in and its glow ignites, once.
// 3. Ranges: slide each product row in (image, then text, then chips and Enquire link) the first time it scrolls into view.
//    About: the three columns drop their text down from the yellow bars the first time they scroll into view.
//    Contact: the heading block, then the form and the four cards, fade up the first time they scroll into view.
//    A tap on a contact card or a hero button plays its hover effect for a moment on touch screens.
//    The hero product image tilts in 3D towards the mouse (or towards a tap on a touch screen).
//    Trust strip: its CSS stripe animation is paused while the strip is off screen.
(function () {
  // Hero video swap. It stops here on pages without the hero video, such as privacy.html.
  var button = document.getElementById('videoToggle');
  var stage = document.getElementById('heroStage');
  var image = document.getElementById('heroImage');
  var video = document.getElementById('heroVideo');
  if (!button || !stage || !image || !video) return;

  var label = button.querySelector('.btn__label');
  var labelShow = label ? label.textContent : '';
  var labelHide = 'Hide setup video';

  var DURATION = 400;                        // ms, length of the whole transition
  var EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';

  // The incoming item fades in while rising and growing slightly;
  // the outgoing item fades out while easing back and down.
  var FRAMES_IN = [
    { opacity: 0, transform: 'translateY(12px) scale(0.96)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' }
  ];
  var FRAMES_OUT = [
    { opacity: 1, transform: 'translateY(0) scale(1)' },
    { opacity: 0, transform: 'translateY(8px) scale(0.98)' }
  ];

  var busy = false;                          // ignore clicks while a transition runs
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function playVideo() {
    var started = video.play();            // allowed: it follows a click
    if (started && started.catch) started.catch(function () {});
  }

  // No animation: reduced-motion visitors, or browsers without the Web Animations API.
  function swapInstantly(showVideo) {
    video.hidden = !showVideo;
    image.hidden = showVideo;
    if (showVideo) playVideo(); else video.pause();
  }

  function swapAnimated(showVideo) {
    var incoming = showVideo ? video : image;
    var outgoing = showVideo ? image : video;

    // The stage has a fixed shape (set in CSS), so both items just cross-fade in place.
    // .is-leaving (layout.css) lifts the outgoing item out of the flow. inert blocks clicks and focus.
    outgoing.classList.add('is-leaving');
    outgoing.inert = true;
    incoming.hidden = false;

    var timing = { duration: DURATION, easing: EASING };
    var animations = [
      outgoing.animate(FRAMES_OUT, { duration: DURATION, easing: EASING, fill: 'forwards' }),
      incoming.animate(FRAMES_IN, timing)
    ];

    if (showVideo) playVideo(); else video.pause();

    function finish() {
      outgoing.hidden = true;
      outgoing.classList.remove('is-leaving');
      outgoing.inert = false;
      animations.forEach(function (a) { a.cancel(); });
      busy = false;
    }
    // finish also runs if an animation is cancelled, so the button never stays locked.
    Promise.all(animations.map(function (a) { return a.finished; })).then(finish, finish);
  }

  button.addEventListener('click', function () {
    if (busy) return;

    var showVideo = video.hidden;

    button.setAttribute('aria-expanded', String(showVideo));
    if (label) label.textContent = showVideo ? labelHide : labelShow;

    if (!video.animate || reduceMotion.matches) {
      swapInstantly(showVideo);
      return;
    }

    busy = true;
    // If animating throws, still make the swap and unlock the button.
    try {
      swapAnimated(showVideo);
    } catch (err) {
      swapInstantly(showVideo);
      busy = false;
    }
  });
})();

// Sticky bar. The contact bar and header scroll away with the page. Once the page has scrolled past their
// full height, the logo and menu row is fixed to the top and slides down; the contact bar stays hidden to
// save space. It stays fixed until the page is scrolled back to where that row naturally sits, just below
// the contact bar, so rejoining the page flow is not visible. Works at every screen size, phones included.
(function () {
  var bar = document.querySelector('.site-top');
  var header = bar && bar.querySelector('.site-header');
  if (!header) return;

  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var DURATION = 800;                        // ms, length of the slide down
  var EASING = 'cubic-bezier(0.3, 0.3, 0.2, 1)';    // moves straight away, then a long soft landing
  // The extra 40px keeps the shadow out of sight while the bar is parked above the screen.
  var FRAMES = [
    { transform: 'translateY(calc(-100% - 40px))' },
    { transform: 'translateY(0)' }
  ];

  var stuck = false;                         // is the bar fixed to the top?
  var slide = null;                          // the slide-down animation while it is running

  function fix() {                           // take the bar out of the page flow (see layout.css)
    bar.classList.add('is-fixed');
    root.classList.add('has-fixed-bar');
  }
  function unfix() {
    bar.classList.remove('is-fixed');
    root.classList.remove('has-fixed-bar');
  }
  function stopSlide() {
    if (slide) { slide.cancel(); slide = null; }
  }

  function setStuck(next, animate) {
    if (next === stuck) return;
    stuck = next;
    bar.classList.toggle('is-stuck', next);  // fades the shadow in and out

    stopSlide();
    if (!next) {                             // back at the top: rejoin the flow
      unfix();
      return;
    }

    fix();
    if (animate && !reduceMotion.matches && bar.animate) {
      slide = bar.animate(FRAMES, { duration: DURATION, easing: EASING });
      slide.onfinish = function () { slide = null; };
    }
  }

  var fullHeight = 0;                        // contact bar + header
  var contactHeight = 0;                     // contact bar only
  // The CSS reads these two heights for the body padding, header strip and anchor offset.
  function measure() {
    bar.classList.add('is-measuring');       // shows the contact bar for a moment, before anything is painted
    fullHeight = bar.offsetHeight;
    var headerHeight = header.offsetHeight;
    bar.classList.remove('is-measuring');
    contactHeight = fullHeight - headerHeight;
    root.style.setProperty('--site-top-height', fullHeight + 'px');
    root.style.setProperty('--header-height', headerHeight + 'px');
  }

  function update(animate) {
    setStuck(window.scrollY > (stuck ? contactHeight : fullHeight), animate);
  }

  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () { ticking = false; update(true); });
  }, { passive: true });
  window.addEventListener('resize', function () { measure(); update(false); });

  root.classList.add('bar-js');
  measure();
  update(false);                             // page may load already scrolled (refresh, back button)
})();

// Everything below plays once, the first time it scrolls into view.
// The intro above the first row fades up line by line.
// Each About column draws its yellow bar in, then drops its heading and paragraph from it.
// Each product row plays this sequence:
//   1. the image slides in from the side it sits on (the sliding itself is CSS, see .slide-pre in theme-final.css),
//   2. the heading, intro and bullet points fade up one after another,
//   3. the spec chips pop,
//   4. the Enquire link fades in and draws its underline.
(function () {
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Leave everything visible and static for reduced-motion visitors and older browsers.
  // This also skips the trust strip, tap and tilt code at the end of this block.
  if (reduceMotion.matches || !('IntersectionObserver' in window) || !Element.prototype.animate) return;

  var EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
  var LINK_DURATION = 500;                   // ms
  var FRAMES_LINK = [
    { opacity: 0, transform: 'translateY(10px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ];

  // Timing (ms). TEXT_DURATION and CHIP_STEP must match the transition and .pop lengths in theme-final.css.
  var TEXT_START = 250;                      // first text line starts this long after the row is revealed
  var TEXT_STEP = 80;                        // gap between text lines
  var TEXT_DURATION = 450;                   // length of each line's fade up
  var CHIP_OVERLAP = 140;                    // chips start this long before the last text line finishes
  var CHIP_STEP = 70;                        // gap between chips
  var LINK_GAP = 60;                         // link starts this long after the last chip starts
  var ABOUT_STEP = 90;                       // gap between the About columns when they sit side by side
  var FRAMES_CARD = [
    { opacity: 0, transform: 'translateY(24px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ];
  var contactRevealedAt = 0;                 // when the Contact heading last played, so the cards can follow it

  function toArray(list) { return Array.prototype.slice.call(list); }

  // The intro above the first row ("What we supply") just fades its lines up one after another.
  // The Contact heading block works the same way. Its container also holds the cards, which are left alone.
  function isContact(el) { return el.parentNode && el.parentNode.id === 'contact'; }

  function introLines(intro) {
    return toArray(intro.children).filter(function (el) { return !el.classList.contains('contact__layout'); });
  }

  function revealIntro(intro) {
    introLines(intro).forEach(function (line, i) {
      line.style.setProperty('--sd', (i * TEXT_STEP) + 'ms');
    });
    if (isContact(intro)) contactRevealedAt = Date.now();
    intro.classList.remove('slide-pre');
  }

  // The enquiry form and contact cards fade up one after another, continuing the heading's cascade. If a card scrolls into view
  // on its own (a phone, where the cards are stacked below the heading), it plays by itself instead.
  // The movement uses the Web Animations API, not a CSS transition, so it can't clash with the hover effect.
  function isCard(el) { return el.classList.contains('card') || el.classList.contains('enquiry'); }

  function revealCard(card) {
    var items = toArray(document.querySelectorAll('.contact__layout > .enquiry, .contact__grid > .card'));
    var i = items.indexOf(card);
    var withHeading = Date.now() - contactRevealedAt < 150;
    // Cards on the same row still follow each other when they play without the heading.
    var sameRowBefore = items.filter(function (c, j) { return j < i && c.offsetTop === card.offsetTop; }).length;
    var delay = withHeading ? (introLines(card.closest('.container')).length + i) * TEXT_STEP : sameRowBefore * TEXT_STEP;
    card.classList.remove('slide-pre');
    card.animate(FRAMES_CARD, { duration: 450, delay: delay, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'backwards' });
  }

  // About columns: the yellow bar draws in, then the heading and paragraph drop from it (the motion itself is CSS).
  // When the columns sit side by side they start 90ms apart; when they are stacked each one plays on its own.
  function isAbout(el) { return el.parentNode && el.parentNode.classList.contains('about__grid'); }

  function revealAbout(col) {
    var cols = toArray(col.parentNode.children);
    var sideBySide = col.offsetTop === cols[0].offsetTop;   // same row as the first column
    col.style.setProperty('--sd', (sideBySide ? cols.indexOf(col) * ABOUT_STEP : 0) + 'ms');
    col.classList.remove('slide-pre');
  }

  // Called once for each element by revealObserver. Picks the sequence that suits it.
  function reveal(row) {
    if (row.classList.contains('hero')) { row.classList.remove('slide-pre'); return; }   // the hero's timing is all CSS
    if (isAbout(row)) { revealAbout(row); return; }
    if (isCard(row)) { revealCard(row); return; }
    if (row.classList.contains('ranges__intro') || isContact(row)) { revealIntro(row); return; }
    var lines = toArray(row.querySelectorAll(':scope > .range__text > h3, :scope > .range__text > p, :scope > .range__text > .feature-list > li'));
    var chips = toArray(row.querySelectorAll('.chips > li'));
    var link = row.querySelector('.more');

    // Text lines: CSS transition, each with its own delay.
    lines.forEach(function (line, i) {
      line.style.setProperty('--sd', (TEXT_START + i * TEXT_STEP) + 'ms');
    });
    var lastLineStart = TEXT_START + Math.max(lines.length - 1, 0) * TEXT_STEP;
    var chipsStart = lastLineStart + TEXT_DURATION - CHIP_OVERLAP;
    var linkStart = chipsStart + (chips.length ? (chips.length - 1) * CHIP_STEP : 0) + LINK_GAP;

    // The image and text start moving as soon as .slide-pre is removed.
    row.classList.remove('slide-pre');

    // Chips: CSS .pop animation, held back by --d0 until the text has filled in.
    chips.forEach(function (chip, i) {
      chip.style.setProperty('--i', i);      // stagger
      chip.style.setProperty('--d0', chipsStart + 'ms');
      chip.classList.remove('pre-reveal');
      chip.classList.add('pop');
    });

    // Link: waits, then fades up here and draws its underline in CSS.
    if (link) {
      setTimeout(function () {
        link.classList.remove('pre-reveal');
        link.animate(FRAMES_LINK, { duration: LINK_DURATION, easing: EASING, fill: 'backwards' });
      }, linkStart);
    }
  }

  // Hidden start state, set once when the page loads.
  function hide(row) {
    row.classList.add('slide-nt', 'slide-pre');   // .slide-nt: no transition while hiding
    void row.offsetWidth;                    // let the browser apply the hidden state first
    row.classList.remove('slide-nt');
    toArray(row.querySelectorAll('.range .chips > li, .range .more')).forEach(function (el) { el.classList.add('pre-reveal'); });
  }

  // Reveal a little before the element is fully on screen (10% up from the bottom edge), then stop watching it.
  var revealObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      revealObserver.unobserve(entry.target);
      reveal(entry.target);
    });
  }, { rootMargin: '0px 0px -10% 0px' });

  toArray(document.querySelectorAll('.hero, .ranges__intro, .range, .about__grid > div, #contact > .container, .enquiry, .contact__grid > .card')).forEach(function (row) {
    hide(row);
    revealObserver.observe(row);
  });

  // The trust strip's stripes drift all the time (CSS), so pause them while the strip is off screen.
  var trust = document.querySelector('.trust');
  if (trust) {
    new IntersectionObserver(function (entries) {
      // The last entry is the latest state.
      trust.classList.toggle('is-paused', !entries[entries.length - 1].isIntersecting);
    }).observe(trust);
  }

  // Touch screens have no hover, so a tap plays the hover effect (the .tap class in theme-final.css) for a moment.
  // This covers the contact cards and both hero buttons.
  toArray(document.querySelectorAll('.contact__grid > .card, .hero .btn')).forEach(function (card) {
    card.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;   // a mouse already gets the hover effect
      card.classList.add('tap');
      clearTimeout(card.tapTimer);
      card.tapTimer = setTimeout(function () { card.classList.remove('tap'); }, 700);
    });
  });

  // Hero product image: it tilts in 3D towards the mouse while the mouse is over it (the tilt itself is CSS, see
  // .is-tilting in theme-final.css). On a touch screen a tap tilts it towards the tap point for a moment instead.
  // Nothing happens while the setup video is showing instead of the image.
  var heroStage = document.getElementById('heroStage');
  var heroImage = document.getElementById('heroImage');
  if (heroStage && heroImage) {
    // Gives the CSS the pointer position as --tx and --ty, from -0.5 to 0.5 across the stage.
    var aim = function (e) {
      var r = heroStage.getBoundingClientRect();
      heroStage.style.setProperty('--tx', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
      heroStage.style.setProperty('--ty', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
    };
    heroStage.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || heroImage.hidden) return;
      aim(e);
      heroStage.classList.add('is-tilting');
    });
    heroStage.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse') heroStage.classList.remove('is-tilting');
    });
    heroStage.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' || heroImage.hidden) return;
      aim(e);
      heroStage.classList.add('is-tilting');
      clearTimeout(heroStage.tiltTimer);
      heroStage.tiltTimer = setTimeout(function () { heroStage.classList.remove('is-tilting'); }, 700);
    });
  }
})();