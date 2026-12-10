import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGameOver, computeMatchState, finalGames, matchResult } from '../js/scoring.js';

const seqOf = (winners) => winners.map((w, i) => ({ seq: i + 1, pointWinner: w }));
const times = (n, w) => Array(n).fill(w);

test('game end rules: 21 by 2, deuce, cap at 30', () => {
  assert.equal(isGameOver(21, 19), true);
  assert.equal(isGameOver(21, 20), false);
  assert.equal(isGameOver(22, 20), true);
  assert.equal(isGameOver(29, 28), false);
  assert.equal(isGameOver(29, 29), false);
  assert.equal(isGameOver(30, 29), true);
  assert.equal(isGameOver(20, 0), false);
});

test('rally winner serves next; service court follows server score parity', () => {
  let st = computeMatchState({ firstServer: 'me' }, []);
  assert.equal(st.server, 'me');
  assert.equal(st.serviceCourt, 'right');
  st = computeMatchState({ firstServer: 'me' }, seqOf(['opponent']));
  assert.equal(st.server, 'opponent');
  assert.equal(st.serviceCourt, 'left'); // opp has 1
  st = computeMatchState({ firstServer: 'me' }, seqOf(['opponent', 'me', 'me']));
  assert.equal(st.server, 'me');
  assert.equal(st.serviceCourt, 'right'); // me 2
});

test('game rolls over, winner serves first next game, match ends at 2 games', () => {
  const g1 = times(21, 'opponent');
  let st = computeMatchState({ firstServer: 'me' }, seqOf(g1));
  assert.equal(st.gameNumber, 2);
  assert.deepEqual(st.score, { me: 0, opp: 0 });
  assert.equal(st.server, 'opponent');
  assert.equal(st.lastEvent, 'game');

  const g2 = [...times(20, 'me'), ...times(20, 'opponent'), 'me', 'me'];
  st = computeMatchState({ firstServer: 'me' }, seqOf([...g1, ...g2]));
  assert.equal(st.gameNumber, 3);
  assert.deepEqual(st.gamesWon, { me: 1, opponent: 1 });
  assert.equal(st.server, 'me');

  const g3 = Array.from({ length: 58 }, (_, i) => (i % 2 ? 'opponent' : 'me')); // 29-all
  st = computeMatchState({ firstServer: 'me' }, seqOf([...g1, ...g2, ...g3]));
  assert.deepEqual(st.score, { me: 29, opp: 29 });
  assert.equal(st.matchPoint, 'opponent'); // both on match point; server (opponent) shown first
  assert.equal(st.gamePoint, 'opponent');
  st = computeMatchState({ firstServer: 'me' }, seqOf([...g1, ...g2, ...g3, 'opponent']));
  assert.equal(st.matchWinner, 'opponent');
  assert.equal(st.isComplete, true);
  assert.deepEqual(finalGames(st), [
    { me: 0, opp: 21 },
    { me: 22, opp: 20 },
    { me: 29, opp: 30 },
  ]);
  assert.equal(matchResult(finalGames(st)), 'opponent');
});

test('interval at 11 and change ends in game 3', () => {
  let st = computeMatchState({}, seqOf(times(11, 'me')));
  assert.equal(st.lastEvent, 'interval');
  const g12 = [...times(21, 'me'), ...times(21, 'opponent')];
  st = computeMatchState({}, seqOf([...g12, ...times(11, 'opponent')]));
  assert.equal(st.gameNumber, 3);
  assert.equal(st.lastEvent, 'change-ends');
});

test('rallies are replayed in seq order regardless of array order', () => {
  const r = seqOf(['me', 'opponent', 'opponent']).reverse();
  const st = computeMatchState({ firstServer: 'me' }, r);
  assert.deepEqual(st.score, { me: 1, opp: 2 });
  assert.equal(st.server, 'opponent');
});
