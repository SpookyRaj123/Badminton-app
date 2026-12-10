// Built-in singles drill library and the mapping from weakness category -> drills.
// For shot categories, drills are split by what's going wrong:
//   error  = most points are lost to my own errors on that shot (fix the technique)
//   defend = most points are lost to the opponent's winners with that shot (fix the response)

export const DRILLS = {
  // ---- serve / receive ----
  'low-serve-targets': { name: 'Low serve target practice', how: 'Tape two targets: the T and the outer corner of the short service line. Serve 20 backhand low serves to each; the shuttle should skim the tape and drop inside the line.', dose: '3 × 20 serves · goal 16/20 on target' },
  'flick-disguise': { name: 'Flick serve disguise', how: 'Same preparation for low and flick serves. A partner calls "low" or "flick" as your racket starts forward; the flick must land in the last metre.', dose: '4 × 10 serves, mixed' },
  'third-shot': { name: 'Serve + third shot', how: 'Serve, the feeder returns with a push, net or rush; you play the third shot to a target and recover to base. Rotate through all return types.', dose: '5 × 8 patterns' },
  'return-attack': { name: 'Attack the low serve', how: 'Stand close to the short service line, racket up. Partner serves low; you push to the rear mid-court, tight net, or kill anything loose.', dose: '4 × 15 returns' },
  'flick-return': { name: 'Flick-serve read and retreat', how: 'Partner mixes low and flick serves. On a flick, turn sideways and get behind the shuttle with a chasse or cross-step and play a clear or drop.', dose: '4 × 12 serves' },

  // ---- net ----
  'spinning-net': { name: 'Spinning net shot drill', how: 'Feeder throws shuttles just over the net. Play spinning net shots from forehand and backhand, slicing under the base so the shuttle tumbles over the tape. Count tumbles.', dose: '4 × 25 shuttles (2 FH, 2 BH)' },
  'net-height': { name: 'Net shot height control', how: 'Stretch a string 15 cm above the tape. Your net shot must pass between the tape and the string. Contact the shuttle as high and early as you can.', dose: '3 × 20 · goal under the string 15/20' },
  'net-kill-tap': { name: 'Net kill tap drill', how: 'Feeder throws loose shuttles above the tape. Keep the racket up, use a short wrist tap downward and stop the follow-through before the net.', dose: '3 × 20 kills · zero net faults' },
  'racket-up-approach': { name: 'Racket-up net approach', how: 'From base, shadow to the front corners with the racket head above the hand. Partner randomly feeds a tight net or a loose one; kill the loose ones and play tight to the rest.', dose: '6 × 30 s' },
  'net-game': { name: 'Half-court net battle', how: 'Play a net-only game inside the service boxes to 11. Any lift or tumble that pops up can be killed.', dose: '3 games to 11' },

  // ---- rear court ----
  'clear-ladder': { name: 'Full-length clear ladder', how: 'Feeder lifts to rear court; clear into a 1 m box by the back line. Turn fully sideways, contact high and in front, with full forearm rotation.', dose: '3 × 15 clears per side' },
  'pressure-clear': { name: 'Clear from off-balance', how: 'Feeder drives fast lifts to both rear corners. Recover with a high, deep defensive clear even when late, then reset to base.', dose: '4 × 45 s' },
  'drop-targets': { name: 'Drop shot target boxes', how: 'Put cones in both front service corners. Play slice and fast drops from the rear court. Count how many hit the net or go past the short service line.', dose: '3 × 20 drops · goal 70% in the box' },
  'drop-retrieval': { name: 'Drop retrieval footwork', how: 'Feeder at the back plays drops and smashes to your front corners. Lunge, reply with a net or lift, and push back to base every time.', dose: '5 × 40 s' },
  'smash-lanes': { name: 'Smash accuracy lanes', how: 'Tape 50 cm lanes along both sidelines. Smash down the lines from mid and rear court; steep angle over pure power.', dose: '4 × 10 smashes · goal 7/10 in lane' },
  'smash-follow': { name: 'Smash and follow in', how: 'Smash, then move forward fast. Feeder blocks to the net; you kill or play a tight net. Repeat the pattern.', dose: '3 × 8 patterns' },
  'smash-defence': { name: 'Smash defence block and drive', how: 'Partner smashes from mid-court. Low wide stance, racket in front. Block straight to the net, then cross, then counter-drive.', dose: '3 × 2 min' },
  'defence-reaction': { name: 'Defensive reaction drill', how: 'Partner hits fast smashes and drives at your body and both sides. Keep the racket up in front and use a short backhand grip.', dose: '4 × 1 min' },

  // ---- mid-court ----
  'flat-drives': { name: 'Flat drive exchanges', how: 'Mid-court drive rally with a partner; the shuttle must never rise more than 30 cm above the tape. Short, compact swings.', dose: '4 × 90 s' },
  'drive-battle': { name: 'Half-court drive battle', how: 'Game to 11 in one half of the court, drives and pushes only. Win the exchange by taking the shuttle earlier.', dose: '3 games to 11' },
  'push-targets': { name: 'Push to the mid-court gap', how: 'From net-height feeds, push flat into the side gap near the doubles long service line. Aim at the opponent\'s backhand hip.', dose: '3 × 20 pushes' },
  'interception': { name: 'Mid-court interception', how: 'Feeder plays pushes and drives to mid-court. Step in with the racket up and take it early with a push or block.', dose: '5 × 40 s' },
  'block-feeds': { name: 'Block to the net from smash feeds', how: 'Partner smashes at 60–70%. Soft grip, absorb the pace and block tight to the net from forehand and backhand.', dose: '3 × 20 blocks' },
  'lift-depth': { name: 'Lift depth ladder', how: 'From the front corners, lift high to the back 1 m. Use a full lunge and a relaxed grip, and recover after each lift.', dose: '3 × 15 lifts per side' },
  'lunge-recovery': { name: 'Lunge and recover', how: 'Shadow to the front corners. Deep lunge, play the shot, push off the heel and recover to base. Add a feeder after two sets.', dose: '6 × 30 s' },

  // ---- footwork ----
  'bh-corner-footwork': { name: 'Backhand-corner footwork', how: 'From base, shadow to the rear backhand corner. Use the backhand turn, or a cross-step for around-the-head. Play the shot and recover. Time each set.', dose: '6 × 30 s · 30 s rest' },
  'around-the-head': { name: 'Around-the-head clear', how: 'Feeder lifts to the rear backhand corner. Take it around the head, clear deep, and recover with a push off the left leg.', dose: '3 × 15 · then 2 × 10 mixed with drops' },
  'bh-clear': { name: 'Backhand clear and drop', how: 'With your back to the net, turn the thumb up and snap the forearm. Alternate clears and drops from rear backhand feeds.', dose: '3 × 12' },
  'fh-corner-footwork': { name: 'Rear forehand footwork and scissor jump', how: 'Shadow to the rear forehand corner with a chasse and scissor jump, land balanced and push back to base. Add a smash or clear with feeds.', dose: '6 × 30 s' },
  'side-defence-footwork': { name: 'Side-to-side defence footwork', how: 'Shadow wide defensive lunges to both mid-court sidelines from a low base stance. Recover with a small push step.', dose: '6 × 30 s' },
  'six-corner': { name: 'Recovery-to-base six-corner footwork', how: 'A partner points to one of six corners at random. Move there, shadow the shot and recover fully to base before the next call.', dose: '6 × 45 s · 45 s rest' },

  // ---- rallies / fitness ----
  'multi-shuttle': { name: 'Multi-shuttle endurance', how: 'Feeder sends 30–40 shuttles to random corners at match pace. Play real shots and do not let quality drop late in the set.', dose: '4 sets · 1:1 rest' },
  'long-rally-game': { name: 'Long-rally conditioned game', how: 'Singles game where no smash is allowed before the 10th shot. Practise patience, length and getting back to base.', dose: '2 games to 15' },
  'first-three': { name: 'First three shots patterns', how: 'Script serve, return and third shot (for example low serve, push, drive). Rehearse each pattern so the start of the rally is automatic.', dose: '5 patterns × 6' },
  'clear-drop-cycle': { name: 'Clear–drop–net cycle', how: 'Cooperative rally pattern: clear, clear, drop, net, lift, then repeat. Keep the shuttle deep and the drops tight, and recover to base after each shot.', dose: '4 × 2 min' },

  // ---- clutch ----
  'pressure-games': { name: 'Pressure games from 18–18', how: 'Play mini-games that start at 18–18 (or 19–19). The loser does 10 shuttle runs. Stick to high-percentage patterns.', dose: '8 mini-games' },
  'pre-point-routine': { name: 'Pre-point routine', how: 'Build a 5-second routine between points: breathe out, adjust strings, decide one simple plan ("serve low, attack the 3rd shot"). Use it in every practice game.', dose: 'Every point in 2 practice games' },
  'comeback-games': { name: 'Comeback games', how: 'Start each practice game 0–4 down. After two points lost in a row, use your reset routine and a safe pattern (deep clear and hold base).', dose: '3 games to 15' },
};

// category -> drill ids. `error`/`defend` lists for shots, `any` for the rest.
export const PLAN = {
  'shot:serve': { error: ['low-serve-targets', 'flick-disguise'], defend: ['third-shot', 'low-serve-targets'] },
  'shot:clear': { error: ['clear-ladder', 'around-the-head'], defend: ['pressure-clear', 'six-corner'] },
  'shot:drop': { error: ['drop-targets', 'clear-drop-cycle'], defend: ['drop-retrieval', 'lunge-recovery'] },
  'shot:smash': { error: ['smash-lanes', 'smash-follow'], defend: ['smash-defence', 'defence-reaction'] },
  'shot:net-shot': { error: ['spinning-net', 'net-height'], defend: ['net-game', 'net-kill-tap'] },
  'shot:net-kill': { error: ['net-kill-tap', 'racket-up-approach'], defend: ['spinning-net', 'net-height'] },
  'shot:lift': { error: ['lift-depth', 'lunge-recovery'], defend: ['smash-defence', 'lift-depth'] },
  'shot:drive': { error: ['flat-drives', 'drive-battle'], defend: ['defence-reaction', 'interception'] },
  'shot:push': { error: ['push-targets', 'interception'], defend: ['interception', 'flat-drives'] },
  'shot:block': { error: ['block-feeds', 'smash-defence'], defend: ['defence-reaction', 'block-feeds'] },
  'zone:front-left': { any: ['lunge-recovery', 'spinning-net', 'racket-up-approach'] },
  'zone:front-right': { any: ['lunge-recovery', 'spinning-net', 'lift-depth'] },
  'zone:mid-left': { any: ['side-defence-footwork', 'smash-defence', 'interception'] },
  'zone:mid-right': { any: ['side-defence-footwork', 'defence-reaction', 'flat-drives'] },
  'zone:back-left': { any: ['bh-corner-footwork', 'around-the-head', 'bh-clear'] },
  'zone:back-right': { any: ['fh-corner-footwork', 'clear-ladder', 'smash-lanes'] },
  'length:short': { any: ['first-three', 'return-attack', 'low-serve-targets'] },
  'length:medium': { any: ['clear-drop-cycle', 'six-corner', 'drop-targets'] },
  'length:long': { any: ['multi-shuttle', 'six-corner', 'long-rally-game'] },
  'phase:serve': { any: ['low-serve-targets', 'third-shot', 'flick-disguise'] },
  'phase:receive': { any: ['return-attack', 'flick-return', 'first-three'] },
  'clutch:late': { any: ['pressure-games', 'pre-point-routine', 'first-three'] },
  'clutch:bounce': { any: ['comeback-games', 'pre-point-routine', 'long-rally-game'] },
};

/**
 * Choose 2–3 drills for a weakness. For shots, lean on the error or defend list
 * depending on what loses the points; the reason is returned for display.
 */
export function drillsFor(cat) {
  const plan = PLAN[cat.key];
  if (!plan) return { focus: null, drills: [] };
  let ids;
  let focus = null;
  if (plan.any) {
    ids = plan.any;
  } else {
    const myErrors = cat.unforced + cat.forced;
    focus = myErrors >= cat.beaten ? 'error' : 'defend';
    const other = focus === 'error' ? 'defend' : 'error';
    ids = [...plan[focus], ...plan[other]];
  }
  const unique = [...new Set(ids)].slice(0, 3);
  return { focus, drills: unique.map((id) => ({ id, ...DRILLS[id] })) };
}
