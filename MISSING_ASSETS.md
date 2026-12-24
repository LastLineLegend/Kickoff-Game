# Missing assets

The released game has 99 sound files. 18 of them are in this repo: the ball sounds,
the chat ping, the post and the overtime horn, cut only from CC0 recordings from Freesound (their originals are in
`assets-src/audio/raw/freesound/`). The other 81 aren't, because they are cut from the **Sonniss GDC Game
Audio Bundles**, whose licence lets anyone use the sounds in a game but not pass them on as sound files. This file
lists each one, with the recording it comes from, and how to put them back.

Fantasy mode's panda and his animations are missing too: see [The panda](#the-panda-fantasy-mode).

Everything else the game has is here: the code, the stadium and its build, the cars, the pitch, the effects, the
interface and the music.

## What happens without them

The game builds and plays. The build lists the sounds really in `game/public/audio/sfx/` (`game/vite.config.ts`) and
the game asks only for those, so nothing fails to load. Without these 81:

- no engine, tyres, boost, jumps, dodges, landings or bumps; no explosions or crowd; no whistles, countdown or
  horns but the overtime one; the menus make no sound;
- the ball still sounds when it's hit and when it bounces, the post rings, and the music plays.

## Where to get them

- **Source:** the Sonniss GDC Game Audio Bundles, free from Sonniss, one bundle a year: https://sonniss.com/gameaudiogdc/
  (this game uses the 2015 to 2020 bundles). The game uses 74 recordings from them, about 930 MB.
- **Licence:** https://sonniss.com/gdc-bundle-license/. Royalty-free, for commercial and non-commercial projects, no
  credit required (the game credits the libraries in `game/public/audio/CREDITS-audio.md` anyway). You may use the
  sounds inside your game; you may not share, sell or give away the sound files themselves. So keep them out of git
  (`sonniss/` and the cut sounds' working folders are in `.gitignore`), out of asset libraries, and away from AI
  services.

## How to put them back

From the top of this repo:

1. `node tools/fetch-sonniss.mjs` downloads the 74 recordings, and only those, from the official mirror into
   `sonniss/` (`--dry` lists them first; `SONNISS_DIR=<folder>` puts them elsewhere). `tools/sonniss-files.json` says
   which sounds each one is for.
2. Install [ffmpeg](https://ffmpeg.org) and Python 3 with numpy and scipy.
3. `python -I assets-src/audio/tools/build.py` cuts, levels and encodes the sounds listed in
   `assets-src/audio/tools/spec.py` into `assets-src/audio/final/`. The sounds made later have their own tools, named
   in the table: run each the same way.
4. `node game/scripts/audio-copy.mjs` copies the sounds the game uses into `game/public/audio/sfx/`.
5. Build the game (`cd game && npm run build`): it plays every sound that's there.

The rebuilt files won't be byte-identical to the released game's, since encoders differ, but they are the same cuts.

## The files

Each row is one sound file in `game/public/audio/sfx/`, the recording it's cut from (bundle year, library, file, and
the part used where it's a part), and the tool that cuts it.

| File | What it is | Recording | Tool |
| --- | --- | --- | --- |
| `ball_hit_heavy_2.opus` | Hard ball hit, variation: the large ball slowed, with two ball thumps under it | ?, , `large ball bounce.wav` (2.7 to 3.4 s); ?, , `200088_RossJuterbock_Exercise Ball Bounce MSH-6.wav` (6.24 to 6.7 s); 2019, TheWorkRoom Audio Post - Ball bounces, `KB005.wav` (8.44 to 8.9 s) | `assets-src/audio/tools/build.py` |
| `ball_hit_heavy_3.opus` | Hard ball hit, variation: a rubber ball played slower and deeper over two ball thumps | ?, , `hit ball rubber.WAV` (34.61 to 35.05 s); ?, , `200088_RossJuterbock_Exercise Ball Bounce MSH-6.wav` (7.0 to 7.46 s); 2019, TheWorkRoom Audio Post - Ball bounces, `KB005.wav` (3.48 to 3.92 s) | `assets-src/audio/tools/build.py` |
| `ball_kick_1.opus` |  | 2016, Stuart Duffield - Soccer SFX, `Ball_Pass_03.wav`, layered with 2018, The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions, `Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav` | `assets-src/audio/tools/ball-kick.py` |
| `ball_kick_2.opus` |  | 2016, Stuart Duffield - Soccer SFX, `Ball_Pass_03.wav`, layered with 2018, The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions, `Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav` | `assets-src/audio/tools/ball-kick.py` |
| `ball_kick_3.opus` |  | 2016, Stuart Duffield - Soccer SFX, `Ball_Pass_03.wav`, layered with 2018, The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions, `Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav` | `assets-src/audio/tools/ball-kick.py` |
| `ball_kick_4.opus` |  | 2016, Stuart Duffield - Soccer SFX, `Ball_Pass_03.wav`, layered with 2018, The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions, `Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav` | `assets-src/audio/tools/ball-kick.py` |
| `ball_net_1.opus` | Ball into the net | 2016, Stuart Duffield - Soccer SFX, `Ball_Net_01.wav` (0.02 to 0.72 s) | `assets-src/audio/tools/build.py` |
| `ball_wall_1.opus` | Ball hitting the wall: a basketball on a backboard | 2017, Sound Ex Machina -  BASKETBALL GAME ULTRA, `Basketball street game - Basketball hits backboard hoop multiple times and catching it with two hands, outdoors 01.wav` (0.0 to 0.64 s) | `assets-src/audio/tools/build.py` |
| `ball_wall_2.opus` | Ball on wall, variation | 2017, Sound Ex Machina -  BASKETBALL GAME ULTRA, `Basketball street game - Basketball hits backboard hoop multiple times and catching it with two hands, outdoors 01.wav` (2.15 to 2.82 s) | `assets-src/audio/tools/build.py` |
| `ball_wall_3.opus` | Ball on wall, variation | 2017, Sound Ex Machina -  BASKETBALL GAME ULTRA, `Basketball street game - Basketball hits backboard hoop multiple times and catching it with two hands, outdoors 01.wav` (4.07 to 4.74 s) | `assets-src/audio/tools/build.py` |
| `ball_wall_4.opus` | Ball on wall, variation | 2017, Sound Ex Machina -  BASKETBALL GAME ULTRA, `Basketball street game - Basketball hits backboard hoop multiple times and catching it with two hands, outdoors 01.wav` (8.01 to 8.64 s) | `assets-src/audio/tools/build.py` |
| `ball_wall_metal_1.opus` | Ball hitting a metal board (advertising hoarding): for posts, crossbar or metal trim | 2016, Stuart Duffield - Soccer SFX, `Ball_Ad_Board_Metal.wav` (0.0 to 0.92 s) | `assets-src/audio/tools/build.py` |
| `ballcam_click.opus` |  | 2015, Eiravaein Works - Start Select: one of its short `StartSelect,UI,...` clicks (any short click from that library will do) | cut by hand |
| `boost_end.opus` | Boost tail, played once on release: the burner shutting off and the jet winding down | 2017, Digital Rain Lab - Driving Forces, `Gas Burner Stereo 4.wav` (24.6 to 26.0 s); 2019, Pole Position - RC Jet, `RC_Jet_Viggen_AJ36_t1_Ext_Start_Ignition_Idle_Blast_Static_on_Ground_Off_Bursts_Right_DPA4062.wav` (61.6 to 62.9 s) | `assets-src/audio/tools/build.py` |
| `boost_ignition.opus` |  | 2018, SoundMorph - STEAMPUNK WEAPONS, `Steampunk Weapons - Rocket Launcher - Shot - 04.wav`, with 2019, Pole Position - RC Jet | `assets-src/audio/tools/boost/boostbuild.py` |
| `boost_loop.opus` | Rocket boost while held: gas burner roar, model jet engine at full blast and a pulse jet underneath | 2017, Digital Rain Lab - Driving Forces, `Gas Burner Stereo 4.wav` (10.0 to 15.7 s); 2019, Pole Position - RC Jet, `RC_Jet_Viggen_AJ36_t1_Ext_Start_Ignition_Idle_Blast_Static_on_Ground_Off_Bursts_Right_DPA4062.wav` (55.2 to 60.9 s); 2020, Pole Position - The Pulse Jet Snowmobile, `Pulse Jet Snowmobile, t1, Onbrd, Start, Fast, Drive, Off, Glide, Stop, Onboard, Behind Driver, Right, DPA4062.wav` (44.0 to 49.7 s) | `assets-src/audio/tools/build.py` |
| `boost_release.opus` |  | 2019, Pole Position - RC Jet, `RC_Jet_Viggen_AJ36_t1_Ext_Start_Ignition_Idle_Blast_Static_on_Ground_Off_Bursts_Right_DPA4062.wav`; 2017, Fascinated Sound - Scene Shop Tool Box, `Compressed Air 06 Hiss and Spurt.wav` | `assets-src/audio/tools/boost/boostbuild.py` |
| `boost_roar_loop.opus` |  | 2019, Pole Position - RC Jet (as above), with 2017, Digital Rain Lab - Driving Forces, `Gas Burner Stereo 4.wav` | `assets-src/audio/tools/boost/boostbuild.py` |
| `boost_start.opus` | Boost ignition, played once as the loop starts: a torch whoosh and the burner lighting | 2018, Soundrangers - Whooshes And Transitions, `torch_whoosh_20.wav` (0.1 to 0.95 s); 2017, Digital Rain Lab - Driving Forces, `Gas Burner Stereo 4.wav` (0.05 to 0.9 s) | `assets-src/audio/tools/build.py` |
| `car_bump_1.opus` | Car bumps another car: metal impact | 2015, Coll Anderson - Car Destruction, `EFX EXT Metal Impact Drop 01 A.wav` (0.0 to 0.3 s) | `assets-src/audio/tools/build.py` |
| `car_bump_2.opus` | Car-to-car bump, variation | 2015, Coll Anderson - Car Destruction, `EFX EXT Metal Impact Smash Move 07 B.M.wav` (0.78 to 1.52 s) | `assets-src/audio/tools/build.py` |
| `car_bump_3.opus` | Car-to-car bump, variation | 2015, Coll Anderson - Car Destruction, `EFX EXT Metal Impact Drop 01 A.wav` (3.66 to 4.48 s) | `assets-src/audio/tools/build.py` |
| `car_bump_4.opus` | Car-to-car bump, variation (short, hard) | 2019, 3maze - FINAL IMPACT, `metal_hit_004.wav` (0.0 to 0.52 s) | `assets-src/audio/tools/build.py` |
| `car_wall_1.opus` | Car hits the wall: heavy metal hit with a scrape | 2017, SoundBits - Just Impacts - Extension II, `Metal_Hit_Crash_199.wav` (0.0 to 0.78 s); 2015, Coll Anderson - Car Destruction, `EFX EXT Car Impacts and Scrapes 19 A.wav` (1.65 to 2.6 s) | `assets-src/audio/tools/build.py` |
| `car_wall_2.opus` | Car hits the wall, variation | 2017, SoundBits - Just Impacts - Extension II, `Metal_Hit_Crash_090.wav` (0.3 to 1.2 s) | `assets-src/audio/tools/build.py` |
| `car_wall_3.opus` | Car hits the wall, variation | 2015, Coll Anderson - Car Destruction, `EFX EXT Metal Impact Drop 01 A.wav` (7.4 to 8.12 s) | `assets-src/audio/tools/build.py` |
| `countdown_beep.opus` | Countdown 3, 2, 1: one beep, 440 Hz | 2019, 2496SoundEffects - Developer Toolkit Pack 1, `App Button Beep Friendly.wav` (4.69 to 5.32 s) | `assets-src/audio/tools/build.py` |
| `countdown_go.opus` | Countdown "go": the same beep an octave up, 880 Hz (electronic beep) | 2019, 2496SoundEffects - Developer Toolkit Pack 1, `App Button Beep Friendly.wav` (0.08 to 0.6 s) | `assets-src/audio/tools/build.py` |
| `crowd_ambience_loop.opus` | Stadium ambience: a football crowd chanting | 2020, Sonic Bat - Soccer Stadium Ambience, `SBssa_Crowd Chanting 019.wav` (0.5 to 23.5 s) | `assets-src/audio/tools/build.py` |
| `crowd_cheer_1.opus` | Cheer: for a save, a big hit or a win | 2018, Soundrangers - Audience Reactions, `audience_cheers_13.wav` (0.1 to 4.6 s) | `assets-src/audio/tools/build.py` |
| `crowd_cheer_2.opus` | Cheer, variation: a short stadium swell | 2019, 2496SoundEffects - Surround At The Show 1 5.1 - 2, `Crowd Cheering Interior Short Swell 2, The Forum Stadium, Applause _STEREO.wav` (0.0 to 6.2 s) | `assets-src/audio/tools/build.py` |
| `crowd_cheer_3.opus` | Cheer, variation: a small crowd cheering and clapping | 2016, Game Audio Factory - GAFSFX03 - Small Crowds Outdoors, `GAF SFX03 - Audience Reactions - Small Crowd Men, Cheer Applause, Long, Decrescendo, Crescendo, EN - ORTF.wav` (0.0 to 8.0 s) | `assets-src/audio/tools/build.py` |
| `crowd_goal_roar_1.opus` | Crowd roar on a goal: a big stadium surge | 2019, 2496SoundEffects - Surround At The Show 1 5.1 - 2, `Crowd Cheering Exterior, Big Surge, Rose Bowl Stadium, Applause _5.1 LCRLsRsLf.wav` (0.4 to 10.6 s) | `assets-src/audio/tools/build.py` |
| `crowd_goal_roar_3.opus` | Crowd roar on a goal, variation: a short arena swell | 2019, 2496SoundEffects - Surround at the Show 2 5.1 - Stereo, `Crowd Cheering Interior, Female Crowd, Short Swell 24, Staples Arena Los Angeles  _5.1 LCRLsRsLf.wav` (0.05 to 4.4 s) | `assets-src/audio/tools/build.py` |
| `crowd_murmur_loop.opus` | Quiet stadium crowd, talking: a calmer bed for kickoff, replays or menus | 2020, Sonic Bat - Soccer Stadium Ambience, `SBssa_Crowd Talking 010.wav` (61.0 to 82.0 s) | `assets-src/audio/tools/build.py` |
| `crowd_ooh_1.opus` | Near miss: a football crowd reacting to a missed goal | 2020, Sonic Bat - Soccer Stadium Ambience, `SBssa_Goal Miss 002.wav` (0.3 to 6.5 s) | `assets-src/audio/tools/build.py` |
| `demo_explosion_1.opus` | Demolition: a car blown up | 2017, Gamemaster Audio -  Explosion Sound Pack, `explosion_large_no_tail_03.wav` (0.0 to 1.0 s); 2020, Pole Position - Car Destruction, `Car_Destruction_Designed_t44_Impacts_Interor.wav` (0.68 to 2.3 s); 2015, Coll Anderson - Car Destruction, `EFX EXT Shattered Glass Impact 10 A.wav` (0.44 to 2.3 s) | `assets-src/audio/tools/build.py` |
| `demo_explosion_2.opus` | Demolition, variation | 2017, Gamemaster Audio -  Explosion Sound Pack, `explosion_med_long_tail_01.wav` (0.0 to 2.0 s); 2015, Coll Anderson - Car Destruction, `EFX EXT Metal Impact Smash Move 07 B.M.wav` (3.83 to 5.3 s); 2019, 3maze - FINAL IMPACT, `glass_bottle_smash_005.wav` (0.0 to 1.3 s) | `assets-src/audio/tools/build.py` |
| `dodge_air_1.opus` |  | 2019, Soundholder - Swipes And Whooshes, `swipes and whooshes broom long stick slow and long swings stereo ORTF 8040.wav`, with the air recordings above | `assets-src/audio/tools/jumpdodge/` |
| `dodge_air_2.opus` |  | 2019, Soundholder - Swipes And Whooshes, `swipes and whooshes broom long stick slow and long swings stereo ORTF 8040.wav`, with the air recordings above | `assets-src/audio/tools/jumpdodge/` |
| `dodge_air_3.opus` |  | 2019, Soundholder - Swipes And Whooshes, `swipes and whooshes broom long stick slow and long swings stereo ORTF 8040.wav`, with the air recordings above | `assets-src/audio/tools/jumpdodge/` |
| `engine_exhaust_high.opus` | Flat-six exhaust at the highest steady RPM in the take while driving | 2016, Pole Position Production - Porsche 911 SC 1981, `Porsche_911_SC_-81_t5_onboard_driving_constant_rpms_exhausts.wav` (393.0 to 401.5 s) | `assets-src/audio/tools/build.py` |
| `engine_exhaust_low.opus` | Flat-six exhaust at a steady low RPM while driving, exhaust microphones | 2016, Pole Position Production - Porsche 911 SC 1981, `Porsche_911_SC_-81_t5_onboard_driving_constant_rpms_exhausts.wav` (69.0 to 80.0 s) | `assets-src/audio/tools/build.py` |
| `engine_exhaust_mid.opus` | Flat-six exhaust at a steady middle RPM while driving | 2016, Pole Position Production - Porsche 911 SC 1981, `Porsche_911_SC_-81_t5_onboard_driving_constant_rpms_exhausts.wav` (249.0 to 260.0 s) | `assets-src/audio/tools/build.py` |
| `engine_idle.opus` | Engine at idle | 2017, Pole Position - Alfa Romeo 4C 2016, `Alfa_Romeo_159_SW_t1_onboard_startup_idle_blip_steadies_shutdown_Engine_1.wav` (25.1 to 29.5 s) | `assets-src/audio/tools/build.py` |
| `flip_whoosh_1.opus` | Double jump / flip whoosh | 2016, SoundBits -  Just Whoosh 3 - Whoosh Essentials, `Whoosh_Cloth_Leather_Fight_174.wav` (0.13 to 0.62 s) | `assets-src/audio/tools/build.py` |
| `flip_whoosh_2.opus` | Double jump / flip whoosh, variation | 2018, Soundrangers - Whooshes And Transitions, `texture_whoosh_02_fast_02.wav` (0.04 to 0.78 s) | `assets-src/audio/tools/build.py` |
| `flip_whoosh_3.opus` | Double jump / flip whoosh, variation (lower) | 2016, SoundBits -  Just Whoosh 3 - Whoosh Essentials, `Whoosh_Rod_Pole_022.wav` (0.02 to 0.62 s) | `assets-src/audio/tools/build.py` |
| `goal_explosion_body.opus` | Goal explosion, body layer alone (two large explosions) | 2017, Gamemaster Audio -  Explosion Sound Pack, `explosion_large_08.wav` (0.0 to 3.3 s); 2018, Olivier Girardot - Guns & Explosions, `Explosion 8.wav` (0.0 to 5.2 s) | `assets-src/audio/tools/build.py` |
| `goal_explosion_crack.opus` | Goal explosion, crack layer alone (firework burst and a mortar): to mix your own | 2016, Bombay Sonic - Fireworks, `FIREWORKS_DR05_01.wav` (0.0 to 3.2 s); 2015, Coll Anderson - Guns, `EFX EXT Mortar Explosion 08.wav` (0.25 to 0.98 s) | `assets-src/audio/tools/build.py` |
| `goal_explosion_crackle.opus` | Goal explosion, crackle tail alone: the firework burst highpassed to its sparkle, ~4 s decaying (the long bright crackle after the blast) | 2016, Bombay Sonic - Fireworks, `FIREWORKS_DR05_01.wav` (0.25 to 4.4 s) | `assets-src/audio/tools/build.py` |
| `goal_explosion_sub.opus` | Goal explosion, sub layer alone (low hit and a distant blast, low-passed) | 2019, 344 Audio - Low Frequency Elements, `Explosive Hit 10 Filtered, Low End.wav` (0.0 to 1.25 s); 2018, Lukas Tvrdon - Distant Blast, `Distant Blast 26.wav` (0.0 to 2.7 s) | `assets-src/audio/tools/build.py` |
| `jump_1.opus` | Jump: compressed-air shot over a deep thump | 2017, Fascinated Sound - Scene Shop Tool Box, `Impact Nail Gun 01 Single Shot Compressed Air and Action.wav` (0.04 to 0.5 s); 2016, Stuart Duffield - Soccer SFX, `Ball_Pass_03.wav` (0.0 to 0.32 s) | `assets-src/audio/tools/build.py` |
| `jump_2.opus` | Jump, variation: air release over a deep thump | 2019, Airborne Sound - Tools, `Air Compressor,Omega,5 hp,20 Gallon,Twin Cylinder,Air Release,x2.wav` (0.0 to 0.56 s); 2016, Stuart Duffield - Soccer SFX, `Keeper_Punch_01.wav` (0.0 to 0.32 s) | `assets-src/audio/tools/build.py` |
| `jump_3.opus` | Jump, variation: air spurt over a ball thump | 2017, Fascinated Sound - Scene Shop Tool Box, `Compressed Air 06 Hiss and Spurt.wav` (1.32 to 1.6 s); 2019, TheWorkRoom Audio Post - Ball bounces, `KB005.wav` (1.83 to 2.2 s) | `assets-src/audio/tools/build.py` |
| `jump_air_1.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box (`Compressed Air 06 Hiss and Spurt.wav`, `Impact Nail Gun 01 ...`), 2017, Digital Rain Lab - Driving Forces (`Gas Burner Stereo 4.wav`) | `assets-src/audio/tools/jumpdodge/` |
| `jump_air_2.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box (`Compressed Air 06 Hiss and Spurt.wav`, `Impact Nail Gun 01 ...`), 2017, Digital Rain Lab - Driving Forces (`Gas Burner Stereo 4.wav`) | `assets-src/audio/tools/jumpdodge/` |
| `jump_air_3.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box (`Compressed Air 06 Hiss and Spurt.wav`, `Impact Nail Gun 01 ...`), 2017, Digital Rain Lab - Driving Forces (`Gas Burner Stereo 4.wav`) | `assets-src/audio/tools/jumpdodge/` |
| `jump_air_4.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box (`Compressed Air 06 Hiss and Spurt.wav`, `Impact Nail Gun 01 ...`), 2017, Digital Rain Lab - Driving Forces (`Gas Burner Stereo 4.wav`) | `assets-src/audio/tools/jumpdodge/` |
| `jump_piston_1.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box, `Impact Nail Gun 01 Single Shot Compressed Air and Action.wav`, layered with 2020, Shapeforms - Hit & Punch, `IMPACT_LOW_THUD_10.wav` | `assets-src/audio/tools/jump-piston.py` |
| `jump_piston_2.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box, `Impact Nail Gun 01 Single Shot Compressed Air and Action.wav`, layered with 2020, Shapeforms - Hit & Punch, `IMPACT_LOW_THUD_10.wav` | `assets-src/audio/tools/jump-piston.py` |
| `jump_piston_3.opus` |  | 2017, Fascinated Sound - Scene Shop Tool Box, `Impact Nail Gun 01 Single Shot Compressed Air and Action.wav`, layered with 2020, Shapeforms - Hit & Punch, `IMPACT_LOW_THUD_10.wav` | `assets-src/audio/tools/jump-piston.py` |
| `land_heavy_1.opus` | Heavy landing: a car chassis dropped on the ground | 2020, Pole Position - Car Destruction, `Car_Destruction_Chassis_Impact_t36_Ext_Drop_on_Ground_Metal_Crash_Bounce_Various_MKH8060.wav` (2.94 to 4.0 s) | `assets-src/audio/tools/build.py` |
| `land_heavy_2.opus` | Heavy landing, variation | 2020, Pole Position - Car Destruction, `Car_Destruction_Chassis_Impact_t36_Ext_Drop_on_Ground_Metal_Crash_Bounce_Various_MKH8060.wav` (11.59 to 12.6 s) | `assets-src/audio/tools/build.py` |
| `land_heavy_3.opus` | Heavy landing, variation | 2020, Pole Position - Car Destruction, `Car_Destruction_Chassis_Impact_t36_Ext_Drop_on_Ground_Metal_Crash_Bounce_Various_MKH8060.wav` (23.68 to 24.6 s) | `assets-src/audio/tools/build.py` |
| `land_light_1.opus` | Light landing thud | 2019, Red Libraries - Bodyfall, `RL_bodyfall_Dirt_M4_Close_Stereo_Hard_Impact_10.wav` (0.02 to 0.62 s) | `assets-src/audio/tools/build.py` |
| `land_light_2.opus` | Light landing thud, variation (soft) | 2019, Red Libraries - Bodyfall, `RL_bodyfall_Wood_Rustic_M2_Distant_Mono_Soft_Impact_07.wav` (0.0 to 0.64 s) | `assets-src/audio/tools/build.py` |
| `land_light_3.opus` | Light landing thud, variation (car chassis settling) | 2020, Pole Position - Car Destruction, `Car_Destruction_Chassis_Impact_t36_Ext_Drop_on_Ground_Metal_Crash_Bounce_Various_MKH8060.wav` (10.2 to 10.75 s) | `assets-src/audio/tools/build.py` |
| `match_end_horn.opus` | Final buzzer stand-in: one boat horn blast at full time | 2019, Pole Position - Narrowboat Gardner 4LW 1960, `narrowboat_t23_var_sfx_horn_various_XY_RSM191.wav` (0.0 to 2.75 s) | `assets-src/audio/tools/build.py` |
| `pad_big_1.opus` | Big boost pad pickup: a full whoosh with an electric surge (designed sounds) | 2018, Soundrangers - Whooshes And Transitions, `morph_whoosh_13.wav` (0.09 to 1.7 s); 2018, Gamemaster Audio - Magic and Spell Sounds, `electric_surge_blast_04.wav` (0.0 to 1.45 s) | `assets-src/audio/tools/build.py` |
| `pad_big_2.opus` | Big boost pad pickup, variation: an energy blast with a torch whoosh (the blast is a designed sound) | 2019, Airborne Sound - Power Accents, `Whoosh,Sound Design,Blast,Energy,Crispy,Very Slow,Crackling Approach.wav` (1.85 to 3.36 s); 2018, Soundrangers - Whooshes And Transitions, `torch_whoosh_20.wav` (0.1 to 0.95 s) | `assets-src/audio/tools/build.py` |
| `pad_small_1.opus` | Small boost pad pickup: a torch whoosh played faster and brighter | 2018, Soundrangers - Whooshes And Transitions, `torch_whoosh_20.wav` (0.1 to 0.95 s) | `assets-src/audio/tools/build.py` |
| `tyre_roll_loop.opus` | Tyre and road roll, wheel-arch microphone at a steady medium speed | 2018, FLYSOUND - Land Rover Defender, `LD2209 Land Rover Defender WHEEL various medium passes.wav` (12.5 to 20.0 s) | `assets-src/audio/tools/build.py` |
| `tyre_skid_loop.opus` | Powerslide / skid: tyres squealing on tarmac while the car circles | 2018, Pole Position - Skids & Screeches Tarmac, `Skids_Tarmac_t4_exterior_skidding_in_circles_MKH8060_stand.wav` (104.0 to 110.5 s) | `assets-src/audio/tools/build.py` |
| `ui_back.opus` | Menu back (designed UI sound) | 2015, Kpow Sounds - UI SOUNDPACKS, `UI_SoundPack11_Back_v1.wav` (0.48 to 0.76 s) | `assets-src/audio/tools/build.py` |
| `ui_click.opus` | Menu click: a real light switch | 2016, 3maze -  Buttons and Switches, `light_switch_019.wav` (0.0 to 0.12 s) | `assets-src/audio/tools/build.py` |
| `ui_hover.opus` | Menu hover / scroll tick (designed UI sound) | 2015, Kpow Sounds - UI SOUNDPACKS, `UI_SoundPack11_Scroll_v09.wav` (0.47 to 0.7 s) | `assets-src/audio/tools/build.py` |
| `ui_select.opus` | Menu confirm (designed UI sound) | 2015, Kpow Sounds - UI SOUNDPACKS, `UI_SoundPack8_Select_v2.wav` (0.47 to 0.74 s) | `assets-src/audio/tools/build.py` |
| `whistle_final.opus` | Referee whistle, the longest note: full time | 2018, The Chris Alan - Musical Oddities - Bells, Whistles, Horns, Percussion and More, `WHISTLE SAMABA SINGLE LONG NOTES VARIOUS STRENGTHS LENGTHS 02.wav` (11.22 to 13.42 s) | `assets-src/audio/tools/build.py` |
| `whistle_long.opus` | Referee whistle, one long note: kickoff | 2018, The Chris Alan - Musical Oddities - Bells, Whistles, Horns, Percussion and More, `WHISTLE SAMABA SINGLE LONG NOTES VARIOUS STRENGTHS LENGTHS 02.wav` (2.78 to 4.26 s) | `assets-src/audio/tools/build.py` |
| `whistle_short.opus` | Referee whistle, short: a restart after a goal | 2018, The Chris Alan - Musical Oddities - Bells, Whistles, Horns, Percussion and More, `WHISTLE SAMABA SINGLE LONG NOTES VARIOUS STRENGTHS LENGTHS 02.wav` (0.12 to 0.66 s) | `assets-src/audio/tools/build.py` |

## The panda (Fantasy mode)

The built game serves these from `game/public/panda/`, like the sounds above, and they stay out of git (`.gitignore`). A
build includes whichever of them are there.

| File | What it is | Where to get it | Without it |
| --- | --- | --- | --- |
| `anims.glb` | His run, idle and cheer | Meshy's animation library (run_fast_3, Idle_12, Cheer_with_Both_Hands): ask chris | No Fantasy mode: the cars alone |
| `panda.glb`, `panda.json` | His body and its size | Not open source: ask chris | A stand-in panda of our own, `fighter.glb` |
| `sprint.glb` | His sprint | "Standard Sprint" on [Mixamo](https://www.mixamo.com): it can be used in a game, royalty-free, but not passed on as a file | He keeps to his run, only faster |

Clips go on the skeleton of `game/public/panda/fighter.glb`, each an action of its own name (`run`, `idle`, `cheer`, `sprint`).
