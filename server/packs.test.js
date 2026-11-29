import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DIFFICULTIES, expandSeason } from '../src/questions.js'

// Jeoparty's Easy and Hard packs (public/data/pack-*.json, from scripts/build-difficulty-packs.py), checked as shipped.
const read = (file) => JSON.parse(readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'))
const packs = { easy: read('pack-easy.json'), hard: read('pack-hard.json') }
const TAGS = {
  easy: ['Kids Week', 'Back to School Week', 'Teen Tournament', 'Celebrity'],
  hard: ['Tournament of Champions', 'Masters', 'Invitational', 'Champions Wildcard', 'Battle of the Decades', 'Greatest of All Time', 'All-Star Games', 'Super Jeopardy!', 'International'],
}
const topicIds = new Set(JSON.parse(readFileSync(new URL('../src/topics.json', import.meta.url), 'utf8')).map((topic) => topic.id))
const MEDIA = /seen here|shown here|heard here|pictured here|clue crew|\(video|\[video|\(audio|this sound|you hear|on the monitor/i

describe('the difficulty packs', () => {
  for (const [name, pack] of Object.entries(packs)) {
    test(`${name}: every category is a complete, playable five-clue category from a ${name} game`, () => {
      assert.equal(pack.pack, name)
      for (const [category, airDate, round, clues, topics, tag] of pack.categories) {
        assert.ok(category && /^\d{4}-\d{2}-\d{2}$/.test(airDate), `${category} ${airDate}`)
        assert.ok(round === 1 || round === 2)
        assert.equal(clues.length, 5, category)
        for (const [clue, response] of clues) { assert.ok(clue && response, category); assert.ok(!MEDIA.test(clue), `${category}: ${clue}`) }
        assert.ok(topics.every((id) => topicIds.has(id)), category)
        assert.ok(TAGS[name].includes(tag), `${category}: ${tag}`)
      }
      for (const [category, airDate, clue, response, tag] of pack.finals) assert.ok(category && airDate && clue && response && TAGS[name].includes(tag))
    })
    test(`${name}: enough to fill both boards many times over, and a Final`, () => {
      const rounds = [1, 2].map((round) => pack.categories.filter((c) => c[2] === round).length)
      assert.ok(rounds.every((count) => count >= 1000), String(rounds))
      assert.ok(pack.finals.length >= 200)
      // Each kind of game is there, not just the biggest.
      for (const tag of TAGS[name].slice(0, 4)) assert.ok(pack.categories.some((c) => c[5] === tag), tag)
    })
  }

  // By category, not by date: a Primetime Celebrity episode sometimes aired the evening of a daytime champions game.
  test('no category is in both Easy and Hard', () => {
    const key = (c) => `${c[1]}|${c[2]}|${c[0]}`, easy = new Set(packs.easy.categories.map(key))
    assert.deepEqual(packs.hard.categories.filter((c) => easy.has(key(c))).map(key), [])
  })

  test('the Primetime Celebrity games from extra_matches.tsv are in Easy, Triple Jeopardy on the second board', () => {
    const recent = packs.easy.categories.filter((c) => c[5] === 'Celebrity' && c[1] >= '2022-09-01')
    assert.ok(recent.length >= 300, String(recent.length))
    assert.ok(recent.some((c) => c[2] === 2))
  })
})

describe('loading a pack', () => {
  test('a pack expands like a season, keeping each game’s tag, with ids that can’t clash with a season’s', () => {
    const pack = { pack: 'easy', categories: packs.easy.categories.slice(0, 40), finals: packs.easy.finals.slice(0, 3) }
    const questions = expandSeason(pack)
    assert.equal(new Set(questions.map((q) => q.id)).size, questions.length)
    assert.ok(questions.every((q) => q.id.startsWith('peasy-') && TAGS.easy.includes(q.tag)))
    const jeoparty = questions.filter((q) => q.round === 'Jeopardy!'), double = questions.filter((q) => q.round === 'Double Jeopardy!')
    assert.deepEqual([...new Set(jeoparty.map((q) => q.value))].sort((a, b) => a - b), [200, 400, 600, 800, 1000])
    if (double.length) assert.deepEqual([...new Set(double.map((q) => q.value))].sort((a, b) => a - b), [400, 800, 1200, 1600, 2000])
    assert.equal(questions.filter((q) => q.round === 'Final Jeopardy!').length, 3)
  })

  test('a season still expands as before, with no tag', () => {
    const questions = expandSeason({ season: 30, categories: [['C', '2014-01-01', 1, [['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', 'D'], ['e', 'E']], [1]]], finals: [['F', '2014-01-01', 'q', 'r']] })
    assert.deepEqual(questions.map((q) => q.id), ['s30-0-0', 's30-0-1', 's30-0-2', 's30-0-3', 's30-0-4', 's30-f0'])
    assert.ok(questions.every((q) => q.tag === undefined))
  })

  test('the setup offers Easy, Classic and Hard, in that order', () => {
    assert.deepEqual(DIFFICULTIES.map((level) => level.id), ['easy', 'classic', 'hard'])
  })
})
