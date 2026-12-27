export const HELP_BOOKS_EN = [
  {
    id: 'hafalan',
    tabLabel: 'Hifz',
    title: 'Hifz Guide',
    chapters: [
      {
        id: 'hafalan_konsep',
        title: 'What Are Sabaq, Sabqi, and Manzil?',
        subtitle: 'Introduction to the three pillars of memorization and daily flow',
        blocks: [
          {
            type: 'p',
            parts: [
              'To help new memorization stick quickly while keeping older memorization solid, the Hifz program divides daily reading into three connected parts:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Sabaq (New Memorization):'], ' the new verses or pages you memorize today according to your daily target.'],
              [['b', 'Sabqi (Last 1–7 Days):'], ' daily reinforcement of the new portions you memorized over the past week. The Sabqi list holds up to ', ['b', '7 recent items'], ' (ordered from #1 oldest to #7 latest).'],
              [['b', 'Manzil (Old Memorization):'], ' long-term retention of well-established portions — coming from Sabqi items that have graduated after 7 days, plus any Juz you select under ', ['b', 'Previously Memorized Juz'], '.']
            ]
          },
          {
            type: 'p',
            parts: [
              ['b', 'How they connect every day: '],
              'Every morning after Fajr, you review from oldest to newest — first ',
              ['b', 'Manzil'],
              ', then the past week\'s ',
              ['b', 'Sabqi'],
              ', and finally add your new ',
              ['b', 'Sabaq'],
              '.'
            ]
          },
          {
            type: 'example',
            title: 'Example Journey of Page 1 (1 Page/Day Target)',
            items: [
              [['b', 'Day 1:'], ' Manzil and Sabqi are still empty. You memorize ', ['b', 'Sabaq: Page 1'], '. At night during evaluation you tap ', ['b', 'SABAQ PASSED'], ' → Page 1 enters Sabqi (Day 1/7).'],
              [['b', 'Day 2:'], ' In the morning you review ', ['b', 'Sabqi: Page 1'], ', then memorize ', ['b', 'Sabaq: Page 2'], '. At night you tap ', ['b', 'SABAQ PASSED'], ' → Page 1 moves to Day 2/7, and Page 2 enters as Day 1/7.'],
              [['b', 'Days 3–8:'], ' Sabqi keeps holding your latest 7 pages. On the morning of Day 8, Page 1 is at Day 7/7 alongside Pages 2–7, with Page 8 as Sabaq.'],
              [['b', 'Starting Day 9:'], ' After completing 7 fluent Sabqi days, Page 1 automatically ', ['b', 'graduates into Manzil'], '! Manzil now cycles Page 1, Sabqi holds Pages 2–8, and Sabaq moves to Page 9.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_mode',
        title: 'Reading Mode vs. Hifz Mode',
        subtitle: 'Choosing a daily Qur\'an reading routine or full memorization program',
        blocks: [
          {
            type: 'p',
            parts: [
              'When first installed, the app starts in ',
              ['b', 'Reading Mode'],
              '. You can switch between Reading Mode and Hifz Mode anytime using the toggle at the top of the Hifz tab.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Reading Mode:'], ' the morning session is titled ', ['b', "Fajr Qur'an Reading"], ', lasts ', ['b', '30 minutes'], ' with 1 step (Reading Target). There is no Manzil, no Sabqi, no 90-minute window, and no Pre-Sleep Evaluation. Daily activities run until ', ['b', 'Bedtime'], ', Sunday continues normally, and your reading position advances as soon as the Fajr session is marked done.'],
              [['b', 'Hifz Mode:'], ' the morning session is titled ', ['b', "Fajr Qur'an Memorization"], ', spans a ', ['b', '90-minute'], ' window with 3 steps (Manzil → Sabqi → Sabaq), optional Maghrib Manzil sessions, Pre-Sleep Evaluation, and Sunday audit rules.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Important note: '],
              'Switching modes never erases your memorization records or your reading position because both are saved separately. If you already completed Fajr Reading today and switch to Hifz Mode on the same day (before logging Manzil/Sabqi), the Fajr Hifz session reopens automatically so you can still complete today\'s review.'
            ]
          }
        ]
      },
      {
        id: 'hafalan_subuh',
        title: 'The 3-Step Fajr Routine',
        subtitle: 'Order of Manzil, Sabqi, Sabaq, the 90-minute window, and preview',
        blocks: [
          {
            type: 'p',
            parts: [
              'In Hifz Mode, the main Fajr block starts after Fajr plus your preparation delay (default +15 min) and is structured to fit inside a ',
              ['b', '90-minute'],
              ' window.'
            ]
          },
          {
            type: 'ol',
            items: [
              [['b', 'Step 1 · Manzil:'], ' reviewing older memorization (30 min when < 7 Juz; when > 7 Juz it is 45 min, or 40 min with Maghrib Manzil enabled). Tap ', ['b', 'START MANZIL >'], ' to begin, then tap ', ['b', 'DONE MANZIL >'], ' if fluent or ', ['b', 'REPEAT MANZIL TOMORROW'], ' if it needs more work.'],
              [['b', 'Step 2 · Sabqi:'], ' reviewing the last 7 days of memorization (30 min when < 7 Juz; 20 min when > 7 Juz). Tap ', ['b', 'START SABQI >'], ' (or ', ['b', '< MANZIL'], ' to step back), then tap ', ['b', 'DONE SABQI >'], ' or ', ['b', 'REPEAT SABQI TOMORROW'], '.'],
              [['b', 'Step 3 · Sabaq:'], ' memorizing today\'s new portion (30 min when < 7 Juz; when > 7 Juz it is 25 min, or 30 min with Maghrib Manzil enabled). Tap ', ['b', 'START SABAQ >'], ' (or ', ['b', '< SABQI'], ' to step back), then tap ', ['b', 'DONE SABAQ >'], ' (or ', ['b', 'DONE AUDIT >'], ' on Sunday audit).']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Unified 90-minute timer, RESET, & overrun:'], ' a single timer card displays the ', ['b', '90-MIN WINDOW'], ' countdown from ', ['b', '01:30:00'], ' alongside a ', ['b', 'RESET'], ' button once started. Remaining time carries smoothly across steps. Passing a step checkpoint switches its label to ', ['b', 'MANZIL TIME UP'], ' / ', ['b', 'SABQI TIME UP'], ' / ', ['b', 'SABAQ TIME UP'], ' (e.g., ', ['b', '+00:01'], ') and shifts flexible activities afterward to avoid overlap.'],
              [['b', 'Multi-part targets:'], ' when Manzil or Sabqi spans multiple separate ranges, ', ['b', '<'], ' and ', ['b', '>'], ' buttons appear once the timer starts so you can step through each part up to the final one. Tapping the ', ['b', 'START'], ' box jumps directly to that page in the Qur\'an Reader.'],
              [['b', 'Checking upcoming targets (Preview):'], ' before Fajr or after bedtime, tap the step card or ', ['b', '<'], ' / ', ['b', '>'], ' / ', ['b', 'SABQI'], ' / ', ['b', 'SABAQ'], ' to preview tomorrow\'s portions.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_sabaq',
        title: 'New Memorization Target (Sabaq)',
        subtitle: 'Five daily target sizes, Juz scope, and Sunday rules',
        blocks: [
          {
            type: 'p',
            parts: [
              'Inside ',
              ['b', 'New Memorization (Sabaq)'],
              ' (or ',
              ['b', 'Reading Target'],
              ' in Reading Mode), you can configure your daily portion size and mushaf boundaries:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', '1/4 Page per Day:'], ' splits standard 15-line pages into Lines 1–4, 5–8, 9–12, and 13–15 (on the 8-line opening pages 1 and 2, the quarters adapt automatically).'],
              [['b', '1/2 Page per Day:'], ' splits each page into ', ['b', 'TOP'], ' and ', ['b', 'BOTTOM'], ' halves.'],
              [['b', '1 Page per Day:'], ' one full page every day.'],
              [['b', 'Multiple Pages (N Pages):'], ' 1 to 20 pages per day. Above 1 page in a single 30-minute step, the app shows a reminder that retention may suffer.'],
              [['b', 'Ayah Target (N Ayahs):'], ' 1 to 150 ayahs per day. Above 15 ayahs in 30 minutes, a reminder suggests considering a lighter pace.']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Memorization / Reading scope:'], ' choose ', ['b', 'Whole mushaf'], ' (Pages 1–604), pick any single ', ['b', 'Juz 1–30'], ', or set custom ', ['b', 'Start page'], ' and ', ['b', 'End page'], ' limits (or start/end Surah and Ayah in Ayah Target mode).'],
              [['b', 'Juz switch confirmation:'], ' in Hifz Mode, if you are currently targeting a specific Juz and still have active Sabqi items in it, switching to another Juz asks for confirmation because changing Juz clears that Juz\'s remaining Sabqi queue.'],
              [['b', 'Sunday rule:'], ' by default (', ['b', 'SUNDAY: AUDIT ONLY'], '), Sunday is reserved for reviewing the past 7 days of Sabqi without new Sabaq. Tap the toggle to ', ['b', 'SUNDAY: NEW SABAQ ON'], ' if you prefer memorizing new ayahs on Sundays too.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_sabqi',
        title: '7-Day Sabqi & Graduating to Manzil',
        subtitle: 'How Sabqi ages, holds on repeat, and graduates a full Juz',
        blocks: [
          {
            type: 'p',
            parts: [
              'Each item in the ',
              ['b', 'Sabqi List'],
              ' shows its queue position (#1 to #7) and its age (',
              ['b', 'DAY 1/7'],
              ' through ',
              ['b', 'DAY 7/7'],
              ').'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'When Sabqi ages by 1 day:'], ' every item in Sabqi advances by 1 day when you complete Sabqi fluently (tapping ', ['b', 'DONE SABQI >'], ' or finishing the Fajr block without repeating) and close the day at ', ['b', 'Pre-Sleep Evaluation'], '. An item completing Day 7/7 automatically graduates into ', ['b', 'Manzil'], '.'],
              [['b', 'When Sabqi holds steady:'], ' if you tap ', ['b', 'REPEAT SABQI TOMORROW'], ' or leave Sabqi unfinished, every Sabqi item keeps its current day count and nothing graduates to Manzil.'],
              [['b', 'Partial pages:'], ' in 1/4-page, 1/2-page, or Ayah Target modes, a page counts as a full Manzil page only after every line or ayah on that page has graduated to Manzil. Earlier parts that graduate first are preserved accurately as partial spans so nothing is lost or miscounted.'],
              [['b', 'Auto-graduating a full Juz to Manzil:'], ' when targeting a single Juz preset (such as Juz 30), once every page in that Juz is memorized and its entire Sabqi queue finishes graduating (0 Sabqi remaining), that Juz is automatically checked in ', ['b', 'Previously Memorized Juz'], '.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_manzil',
        title: 'Manzil (< 7 Juz vs. > 7 Juz)',
        subtitle: 'Automatic tier switching, Maghrib splits, and cycle rotation',
        blocks: [
          {
            type: 'p',
            parts: [
              'The memorization tier switches automatically based on the total pages in Manzil (graduated full pages plus pages from ',
              ['b', 'Previously Memorized Juz'],
              '):'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Memorization < 7 Juz (up to 141 pages):'], ' the default pace is ', ['b', '10 pages/day'], ' at Fajr. Enabling ', ['b', 'MAGHRIB MANZIL'], ' lets you stay at 10 pages (split across Fajr and Maghrib) or step up to ', ['b', '20 pages/day'], ' (half at Fajr, half after Maghrib).'],
              [['b', 'Memorization > 7 Juz (over 141 pages):'], ' activates automatically once total Manzil pages exceed ', ['b', '141 pages'], ' (or once Sabaq passes page 141 on a Whole mushaf target). Daily pace switches to ', ['b', '1 Juz/day'], ' (optionally split across Fajr & Maghrib) or ', ['b', '2 Juz/day'], ' (1 Juz at Fajr and 1 Juz at Maghrib, which requires Maghrib Manzil).'],
              [['b', 'Previously Memorized Juz:'], ' check any Juz 1–30 you memorized before using this app so it immediately rotates in your daily Manzil schedule.'],
              [['b', 'Cycles & Manzil Cycle Day:'], ' ', ['b', 'DAY x/y'], ' tracks today\'s turn in the rotation. Every day your Manzil passes fluently (both Fajr and Maghrib if enabled), the turn advances to the next portion and wraps back to the beginning after a full cycle. You can also adjust the cycle day manually with ', ['b', '−'], ' / ', ['b', '+'], ' under Old Memorization (Manzil).']
            ]
          }
        ]
      },
      {
        id: 'hafalan_tahan',
        title: 'When Not Fluent & Pausing New Memorization',
        subtitle: 'Today-only auto-pause vs. long-term manual pause in Settings',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'REPEAT MANZIL TOMORROW / REPEAT SABQI TOMORROW:'], ' whenever Manzil (Fajr or Maghrib) or Sabqi is not yet solid, tap the repeat button. New memorization (', ['b', 'Sabaq'], ') is paused ', ['b', 'for today only'], ', the weak portion does not advance, and at midnight the pause ', ['b', 'clears automatically'], '. While an automatic repeat is active today, the manual toggle in Hifz Settings stays locked (use ', ['b', 'UNDO LAST ACTION'], ' on Home if tapped by mistake).'],
              [['b', 'Pause New Memorization (Manual toggle in Settings):'], ' if you want to take a break from adding new Sabaq for several days while keeping Manzil and Sabqi active, tap ', ['b', 'ADD NEW MEMORIZATION'], ' until it switches to ', ['b', 'NEW MEMORIZATION PAUSED'], '. This manual pause ', ['b', 'stays active across days'], ' until you turn it back on in Settings.'],
              [['b', 'Afternoon or evening Hifz activities:'], ' activities with the special ', ['b', 'Memorization'], ' flag (like the default Dhuhr block) normally show today\'s Sabaq target. If Sabaq is paused because Manzil or Sabqi needed repetition, that block automatically displays the repeat target (', ['b', 'REPEAT MANZIL'], ', ', ['b', 'REPEAT SABQI'], ', or ', ['b', '1. REPEAT MANZIL'], ' then ', ['b', '2. REPEAT SABQI'], '). If paused manually with no failed portion, it displays ', ['b', 'Sabaq Paused'], '.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_evaluasi',
        title: 'Pre-Sleep Evaluation, Undo, Daily Reset, & Day Rollover',
        subtitle: 'Closing the day cleanly, undoing mistakes, and midnight transitions',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Pre-Sleep Evaluation:'], ' if today\'s Manzil and Sabqi passed and Sabaq ran, tap ', ['b', 'SABAQ PASSED'], ' (adds today\'s Sabaq to Sabqi, ages Sabqi, and advances Manzil) or ', ['b', 'REPEAT SABAQ TOMORROW'], ' (keeps Sabaq for tomorrow with a morning reminder while fluent Sabqi and Manzil advance). If Sabaq was paused, today is a Sunday audit, or your target is finished, tap ', ['b', 'MARK DONE'], ' (or ', ['b', 'COMPLETE SUNDAY AUDIT'], ') to close the day.'],
              [['b', 'Undo Last Action:'], ' the Undo button at the bottom of Home keeps up to ', ['b', '30 recent actions'], ' from today so you can step backward if you tapped something by mistake.'],
              [['b', 'Reset Today\'s Activity (in System tab):'], ' clears today\'s completed marks, running timers, and daily repeat flags, and rolls back any Sabaq/Sabqi/Manzil progress recorded today (while keeping any manual Sabaq pause set in Settings).'],
              [['b', 'Midnight day rollover:'], ' if you finished the Fajr session yesterday with Sabaq stopped (due to Manzil/Sabqi repeat or manual pause) and forgot to tap Pre-Sleep Evaluation, the app automatically finalizes yesterday\'s Manzil/Sabqi update when the date changes. However, if you started yesterday without a pause and forgot to log Evaluation (or missed Maghrib Manzil), this morning shows ', ['b', 'YESTERDAY UNLOGGED · DAY HELD · LOG EVALUATION!'], '.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'jadwal',
    tabLabel: 'Schedule',
    title: 'Schedule Guide',
    chapters: [
      {
        id: 'jadwal_Linimasa',
        title: 'How Daily Scheduling & the Timeline Work',
        subtitle: 'Reading the 2/3-lane 24-hour timeline, category filters, & Worship cards',
        blocks: [
          {
            type: 'p',
            parts: [
              'The Schedule tab arranges your entire day from ',
              ['b', 'wake-up until sleep'],
              '. You can pick any day from ',
              ['b', 'Sunday–Saturday'],
              ' at the top to inspect today\'s schedule or plan other days of the week.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Automatic 2-lane & 3-lane timeline:'], ' when all Worship presets are off, the timeline uses 2 lanes (top for Hifz/Reading and Evaluation; bottom for regular activities). Enabling any Worship preset expands the track into ', ['b', '3 lanes'], ', adding a middle lane for ', ['b', 'Worship & Sunnah'], ' — including a translucent ', ['b', 'Mon & Thu Fasting'], ' band from Fajr to Maghrib on Mondays and Thursdays, plus ', ['b', '8 Rawatib'], ' markers spaced cleanly beside obligatory prayers (on Fridays, post-Jumu\'ah counts in the post-Dhuhr slot). The thin vertical line marks the current clock time.'],
              [['b', 'Category filter pills & tap-to-scroll:'], ' right beneath the timeline are filter pills for ', ['b', 'All'], ', ', ['b', 'Hifz'], ' (or ', ['b', 'Reading'], '), ', ['b', 'Worship & Sunnah'], ' (shown when at least one Worship preset is enabled), and ', ['b', 'Activities'], '. Choosing a category dims the other lanes on the timeline while filtering the cards below. Tapping any segment on the timeline resets the filter if needed and scrolls straight to its card.'],
              [['b', 'Quick-logging Worship inside Schedule:'], ' on today\'s schedule cards, you can tap prayer quality buttons, toggle Sunnah checklists, or step ', ['b', 'Rawatib Sunnah (0–8)'], ' directly in place. Previewing other days of the week keeps Worship cards read-only so today\'s logs cannot be altered accidentally.'],
              [['b', 'Schedule warning banner on Home:'], ' if you see a banner such as ', ['b', 'CONFLICT'], ', ', ['b', 'TRIMMED'], ', or ', ['b', 'EXCEEDS BEDTIME'], ', tap it to jump straight to the Schedule tab. On each schedule card, shifted or trimmed items show both ', ['b', 'PLANNED SCHEDULE'], ' and ', ['b', 'TIME SHIFTED / TRIMMED'], ' or ', ['b', 'STATUS'], '.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_waktu',
        title: '3 Activity Time Types',
        subtitle: 'Fixed clock times, prayer-linked times, or chained after another activity',
        blocks: [
          {
            type: 'p',
            parts: [
              'When creating or editing an activity via ',
              ['b', '+ Add Activity'],
              ', you can anchor its start time in three ways:'
            ]
          },
          {
            type: 'ol',
            items: [
              [['b', 'Clock Time:'], ' starts at a specific clock time you choose (for example, ', ['b', '09:00'], ').'],
              [['b', 'Prayer +/− Minutes:'], ' adjusts automatically relative to any of the five daily prayers from ', ['b', '−120'], ' to ', ['b', '+240 minutes'], ' (for example, ', ['b', 'Dhuhr +15 min'], ').'],
              [['b', 'After Activity:'], ' scheduled right after another activity finishes plus a gap of ', ['b', '0'], ' to ', ['b', '240 minutes'], ' — can follow Fajr Memorization/Reading, Maghrib Manzil, or another custom activity in a chain.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Inherited active days: '],
              'An activity set to run ',
              ['b', 'After Activity'],
              ' can only be active on days when its parent activity is also scheduled. If the parent\'s active days shrink, or the parent is disabled or skipped because of a conflict on a given day, dependent activities automatically adjust or are skipped with a clear note.'
            ]
          }
        ]
      },
      {
        id: 'jadwal_bentrok',
        title: 'Conflict Rules (Keep, Shift, Skip) & Flexible vs. Fixed Duration',
        subtitle: 'Handling overlapping times and automatic trimming on busy days',
        blocks: [
          {
            type: 'p',
            parts: [
              'Each activity has two scheduling behaviors so your day stays realistic even when plans get crowded:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'If Conflict — Keep:'], ' keeps the activity at its planned clock time even when it overlaps another item (displays a conflict notice, and while its window is active it can take priority on Home over flexible blocks).'],
              [['b', 'If Conflict — Shift:'], ' if its start time overlaps another item (or has already passed before starting), it automatically shifts to the next free slot with a 5-minute transition gap.'],
              [['b', 'If Conflict — Skip:'], ' if another block occupies its start time or it cannot finish before the nightly cutoff, the activity is skipped for that day only.']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Flexible Duration (Trimmable):'], ' when the day is overloaded past the nightly cutoff, the scheduler proportionally trims flexible activities (down to a minimum floor of 25% of original duration or 10 minutes) so everything still fits before bedtime.'],
              [['b', 'Fixed Duration:'], ' never trimmed under any condition. If it still runs past the cutoff, it is flagged as ', ['b', 'Exceeds Bedtime'], '.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_timer',
        title: 'Manual vs. Automatic Timers & Special Activities',
        subtitle: 'Timer start behavior plus Memorization and Commute options',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Manual Timer (Tap Start):'], ' when the activity window arrives, the timer waits for you to tap ', ['b', 'START TIMER'], '. Its focus timer can be shorter than the scheduled window (e.g., a 60-minute window with a 30-minute timer). While running, the projected end time updates live so chained items stay aligned.'],
              [['b', 'Automatic Timer:'], ' counts down automatically according to the clock across the scheduled window without requiring a start tap.'],
              [['b', 'Special Activity — Memorization:'], ' embeds today\'s active memorization or reading target card inside that activity on Home (such as the default Dhuhr activity).'],
              [['b', 'Special Activity — Commute:'], ' built for travel blocks; automatically locks the activity to ', ['b', 'Keep'], ', ', ['b', 'Fixed Duration'], ', automatic clock timer, and no memorization target.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_batas',
        title: 'End-of-Day Cutoffs & Schedule Profiles 1–3',
        subtitle: 'Nighttime schedule limits and switching between three activity presets',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'End-of-Day Cutoffs:'], ' in ', ['b', 'Hifz Mode'], ', daily activities end by ', ['b', 'Evaluation Time'], ' so the ', ['b', 'Pre-Sleep'], ' window stays dedicated to ', ['b', 'Evaluation'], ', followed by ', ['b', 'Rest & Protected Sleep'], ' until wake-up. In ', ['b', 'Reading Mode'], ', daily activities run up to ', ['b', 'Bedtime'], '.'],
              [['b', 'Activity Schedule Profiles (Profile 1–3):'], ' you can save up to 3 separate activity presets — for example, Profile 1 for workdays, Profile 2 for weekends, and Profile 3 for special weeks. Switching profiles swaps only the activity list; your memorization progress and prayer settings stay unchanged.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'quran',
    tabLabel: "Qur'an",
    title: "Qur'an Guide",
    chapters: [
      {
        id: 'quran_navigasi',
        title: 'Turning Pages (‹ / › & Swipe), Right/Left Mushaf Sides, & Quick Search',
        subtitle: 'Offline mushaf navigation, horizontal swipes, and ayah jump syntax',
        blocks: [
          {
            type: 'p',
            parts: [
              'The Qur\'an Reader works completely ',
              ['b', 'offline'],
              ' following the standard Madani mushaf layout (15 lines on general pages and 8 lines on pages 1–2) with automatic text fitting so every line stays whole without horizontal clipping.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Page buttons & swipe gesture:'], ' tap ', ['b', '‹'], ' on the left of the top bar — or swipe from left to right — to turn to the next page (matching an Arabic mushaf), and tap ', ['b', '›'], ' on the right — or swipe from right to left — to return to the previous page.'],
              [['b', 'Right / Left Side & Location Info:'], ' the top line displays the current page, surah, and ayah; the second line shows the Juz number, printed mushaf page side (', ['b', 'Right'], ' for odd pages, ', ['b', 'Left'], ' for even pages), and the name of the currently highlighted target.'],
              [['b', 'Quick Search:'], ' tap the center area of the top bar to open search & navigation. You can pick any page (1–604), pick a surah (1–114), or type a page or ayah directly.'],
              [['b', 'Input examples:'], ' type ', ['b', '15'], ' (jumps to ayah 15 in the current surah), ', ['b', '19,1'], ' or ', ['b', '2:255'], ' (jumps to a specific Surah and Ayah).']
            ]
          }
        ]
      },
      {
        id: 'quran_sorotan',
        title: 'Green Highlights (Highlighted vs. Not Highlighted) & Jump to Target',
        subtitle: 'Distinguishing the active target from today\'s other targets',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Green highlights:'], ' the exact lines or ayahs belonging to your current target on Home (Manzil, Sabqi, Sabaq, Maghrib Manzil, or Reading Target) are shaded in soft green down to exact line and split-ayah boundaries. During a regular non-Hifz activity, the reader highlights today\'s ', ['b', 'Sabaq'], ' target when available.'],
              [['b', 'Jump to target dropdown:'], ' inside the search modal, tap ', ['b', 'Jump to target'], ' to see all of today\'s active targets:'],
              [['b', '(Highlighted):'], ' the portion currently highlighted as your primary target — opening it displays the green shading on its ayahs or lines.'],
              [['b', '(Not highlighted):'], ' today\'s other targets (for instance, during Sabaq time you can quickly check today\'s Manzil or Sabqi pages without changing the primary green highlight).']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Shortcut from Home: '],
              'You can also tap the ',
              ['b', 'START'],
              ' box directly on any target card on Home to open the Qur\'an Reader straight to the start of that exact portion.'
            ]
          }
        ]
      },
      {
        id: 'quran_resume',
        title: 'Remembering Your Last-Read Target Page',
        subtitle: 'Saving your reading spot inside the target without overwriting it elsewhere',
        blocks: [
          {
            type: 'p',
            parts: [
              'As you turn pages within the currently highlighted target range (or scroll inside it), the app automatically remembers ',
              ['b', 'the last page and ayah'],
              ' you read within that target.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Safe when browsing other pages:'], ' if you search for another surah or visit pages outside the target highlight (including items labeled ', ['b', 'Not highlighted'], '), your saved target spot is never overwritten.'],
              [['b', 'Automatic resume:'], ' when returning to Home and reopening the Qur\'an tab from the bottom bar, the reader takes you right back to your last target page as long as the active target has not changed.'],
              [['b', 'When it returns to the start:'], ' the reader opens at the beginning of the new portion whenever the target advances to the next step or day, when you switch parts via ', ['b', '<'], ' / ', ['b', '>'], ' on Home, or when you tap the ', ['b', 'START'], ' box directly.']
            ]
          }
        ]
      },
      {
        id: 'quran_uji_hafalan',
        title: 'Memorization Test Mode (Hide & Reveal Ayahs)',
        subtitle: 'Testing memorization directly on the mushaf page word by word or ayah by ayah',
        blocks: [
          {
            type: 'p',
            parts: [
              'Tap the book icon in the reader\'s top bar to switch between normal reading (open book) and ',
              ['b', 'Memorization Test Mode'],
              ' (closed book). All green target highlights remain intact while the bottom navigation bar is replaced by a 5-button test bar.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Initial hint mode (far-right button):'], ' choose ', ['b', 'A'], ' to keep the first ', ['b', '2 words'], ' of each ayah visible as a memory prompt, or tap to switch to the ', ['b', 'ayah marker (۝)'], ' icon to hide all words so only the ayah-end numbers remain visible.'],
              [['b', 'Hide style (far-left button):'], ' toggle between ', ['b', 'Capsule'], ' (soft shaded pills covering hidden words) and ', ['b', 'Blank'], ' (empty space keeping exact mushaf line alignment).'],
              [['b', 'Step buttons (+1, <, >):'], ' tap ', ['b', '+1'], ' to reveal one hidden word at a time, tap ', ['b', '<'], ' to reveal the entire next ayah, or tap ', ['b', '>'], ' to hide the last revealed ayah back to its initial hint.'],
              [['b', 'Tap directly on the page:'], ' tap any hidden word or blank space to reveal everything up to that word (or tap an already revealed word to step backward), or tap an ayah marker number to reveal completely up to that ayah.'],
              [['b', 'Turning pages & exiting:'], ' turning to a new page starts fresh on that page, while switching hide styles or peeking at the open-book view on the same page keeps your current reveal progress. Tap the book icon again or press Back to return to normal reading.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'cadangan',
    tabLabel: 'Backup',
    title: 'Backup Guide',
    chapters: [
      {
        id: 'cadangan_lokal',
        title: 'Local Device Storage & Full-Storage Warnings',
        subtitle: 'Keeping data private on your device and handling storage warnings',
        blocks: [
          {
            type: 'p',
            parts: [
              'All of your daily schedules, activity lists in Profiles 1–3, memorization and reading progress, and daily logs are stored ',
              ['b', 'locally on your device'],
              '. The app requires no account and never sends your data to any external server.'
            ]
          },
          {
            type: 'p',
            parts: [
              'To protect against accidental data loss, the app also keeps verified automatic backups inside your device storage and restores them automatically if app storage is cleared.'
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'If a warning appears: '],
              'If Home displays ',
              ['b', 'STORAGE FULL · BACKUP SCHEDULE'],
              ' or a limited file-viewer notice, open the System tab and tap ',
              ['b', 'Download Schedule & Settings'],
              ' right away to save a safe backup file to your device folder.'
            ]
          }
        ]
      },
      {
        id: 'cadangan_file',
        title: 'Download & Upload Schedule & Settings',
        subtitle: 'What the backup file holds, safety checks, and condition after restore',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'What is saved in the backup file?'], ' ', ['b', 'Your Display & Device'], ' Preferences, all activity lists across ', ['b', 'Profiles 1–3'], ' plus which profile is active, full Qur\'an progress (Reading/Hifz mode, daily target size, page/Juz/ayah scope, Manzil & Sabqi records, Previously Memorized Juz, Sunday rule, Manzil pace & Maghrib sessions, manual pause, Manzil turn & reading position), prayer times with Fajr offset, Worship tracking presets and up to 370 days of prayer/Sunnah logs (including Rawatib 0–8), and Advanced Settings.'],
              [['b', 'Why might an uploaded backup file be rejected?'], ' Before applying a file, the app validates its full structure and consistency. If the file comes from an unknown source, is corrupted/incomplete, or contains invalid rules (such as reversed page bounds, empty active days, duplicate activity IDs, or more than 7 Sabqi items), the upload is rejected automatically and your current schedule ', ['b', 'remains safely untouched'], '.'],
              [['b', 'Today\'s status after a successful Upload:'], ' your activity lists and long-term progress are restored immediately from the backup file. Today\'s completion checkmarks, running timers, temporary repeat flags, and Undo history start clean for today\'s date so your schedule is ready to run.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'ibadah',
    tabLabel: 'Worship',
    title: 'Worship Guide',
    chapters: [
      {
        id: 'ibadah_aktivasi',
        title: 'Enabling Prayer & Sunnah Tracking',
        subtitle: 'Choosing daily worship practices to log without shifting your schedule',
        blocks: [
          {
            type: 'p',
            parts: [
              'In the ',
              ['b', 'Worship'],
              ' tab inside Settings, seven optional tracking presets are available and all start off so you only track what helps you:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', '5 Daily Prayers:'], ' enables logging quality for Fajr, Dhuhr, Asr, Maghrib, and Isha (', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', or ', ['b', 'End Time'], ').'],
              [['b', 'Four Daily Sunnah Toggles:'], ' ', ['b', 'Tahajjud & Witr'], ', ', ['b', 'Morning Adhkar'], ', ', ['b', 'Dhuha Prayer'], ', and ', ['b', 'Evening Adhkar'], '.'],
              [['b', 'Rawatib Sunnah (0–8):'], ' tracks daily Rawatib Sunnah units from ', ['b', '0'], ' to ', ['b', '8'], ' (pre-Fajr, pre-Dhuhr & post-Dhuhr — post-Jumu\'ah counts in this slot on Fridays — pre-Asr, pre-Maghrib & post-Maghrib, plus pre-Isha & post-Isha).'],
              [['b', 'Mon & Thu Fasting:'], ' unlocks on Mondays and Thursdays from Fajr to Maghrib.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Never shifts your schedule: '],
              'Enabling Worship presets never trims or moves your daily activities, reading sessions, or memorization schedule. Enabled presets also appear in the middle lane of your 3-lane Schedule timeline (with 8 Rawatib pips filling progressively as today\'s count rises). Disabling a preset later keeps all previously recorded history intact.'
            ]
          }
        ]
      },
      {
        id: 'ibadah_catatan',
        title: 'Logging Prayers & Sunnah from Home & Schedule',
        subtitle: 'Using the top prayer chip, Schedule cards, Rawatib 0–8 counter, & earlier prayers',
        blocks: [
          {
            type: 'p',
            parts: [
              'In the top bar on Home, tap the rectangular prayer chip next to the clock to open ',
              ['b', 'Worship & Statistics'],
              '. It stays clickable even when all seven tracking presets are off. You can also log today\'s Worship practices directly on their cards inside the ',
              ['b', 'Schedule'],
              ' tab.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Smart default tab:'], ' when any tracking preset is on, the window opens directly to ', ['b', 'Today'], '; when all seven are off, it opens to ', ['b', 'Statistics'], ' so your saved history stays accessible anytime.'],
              [['b', 'Active prayer & earlier catch-up:'], ' the current prayer window is highlighted at the top with three options (', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', ', ['b', 'End Time'], '). Tap an active option again to clear it back to ', ['b', 'Not Recorded'], '. Compact rows below let you catch up earlier prayers from today, while upcoming prayers remain disabled until their time arrives.'],
              [['b', 'Daily Sunnah & Rawatib counter:'], ' enabled Sunnah practices appear in chronological order. Use ', ['b', '−'], ' and ', ['b', '+'], ' on ', ['b', 'Rawatib Sunnah'], ' to count ', ['b', '0 / 8'], ' to ', ['b', '8 / 8'], ' (including 8 daily slots on Fridays), while ', ['b', 'Mon & Thu Fasting'], ' is interactive only on Mondays and Thursdays.']
            ]
          }
        ]
      },
      {
        id: 'ibadah_statistik',
        title: '30-Day Calendar & 12-Month Chart',
        subtitle: 'Inspecting daily details, 3D monthly bars, per-prayer bars, & Sunnah trends',
        blocks: [
          {
            type: 'p',
            parts: [
              'Inside the ',
              ['b', 'Statistics'],
              ' tab, switch between ',
              ['b', '30 Days'],
              ' and ',
              ['b', '12 Months'],
              ':'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', '30-Day Calendar (Mon–Sun):'], ' each date cell is shaded by recorded prayer quality, with dashed hollow squares for unrecorded days. Tap any date cell to inspect all five prayers, completed Sunnah practices, and any ', ['b', 'Rawatib'], ' count (', ['b', 'x/8'], ') recorded on that day.'],
              [['b', '12-Month Stacked Chart:'], ' each 3D monthly bar button stacks from bottom to top: ', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', ', ['b', 'End Time'], ', and ', ['b', 'Not Recorded'], ' at the top up to the month capacity. Tap any month bar to view exact counts and percentages below.'],
              [['b', 'Per-prayer bars & Sunnah cards:'], ' horizontal bars compare all five prayer times individually, followed by Sunnah consistency cards (with ', ['b', 'Rawatib Sunnah'], ' scored out of ', ['b', '8 units per day'], ' and a 12-month dot trend in ', ['b', '12 Months'], ' mode).']
            ]
          }
        ]
      },
      {
        id: 'ibadah_adil',
        title: 'Fair Scoring, "Not Recorded", & Retention',
        subtitle: 'Why unrecorded prayers are neutral, fair denominators, & backup retention',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Not Recorded is neutral:'], ' unlogged prayer windows appear with calm dashed borders (', ['b', 'Not Recorded'], ') rather than punitive colors. Quality percentages are calculated fairly from logged prayers while unrecorded capacity is displayed transparently beside them.'],
              [['b', 'Fair counting rules:'], ' dates before your earliest record and future prayers today are excluded, ', ['b', 'Mon & Thu Fasting'], ' counts only Mondays and Thursdays in its denominator, and ', ['b', 'Rawatib Sunnah'], ' compares total logged units against 8 units per applicable day (including Fridays).'],
              [['b', 'Kept across daily resets:'], ' resetting today in System does not erase your Worship history. Logs are kept for up to ', ['b', '370 days'], ' and included automatically in your downloaded and uploaded backup files.']
            ]
          }
        ]
      }
    ]
  }
];