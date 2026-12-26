import { describe, expect, it } from 'vitest'

import { boardClock } from '../../src/client/board'
import { MAP_BOX, STATE_SHAPES, STATE_SHAPES_LARGE } from '../../src/lib/state-shapes'

const DAY = { date: '2027-01-16', open: '08:30', close: '14:30', places: '37 states' }
const at = (t: string) => boardClock(new Date(t), DAY)

describe('what a results board says, in Nigerian time wherever the visitor is', () => {
  it('counts the days as the countdown does, then the hours', () => {
    expect(at('2026-12-26T04:30:00+01:00')).toEqual({ big: '21', small: 'days to go' })
    expect(at('2026-12-25T22:30:00-05:00')).toEqual({ big: '21', small: 'days to go' }) // the same moment in New York
    expect(at('2027-01-15T08:30:00+01:00')).toEqual({ big: '1', small: 'day to go' })
    expect(at('2027-01-15T20:00:00+01:00')).toEqual({ big: '13', small: 'hours to go' })
    expect(at('2027-01-16T08:29:59+01:00')).toEqual({ big: '1', small: 'hour to go' })
  })
  it('says polls are open, then that the count is on, and never shows a figure of its own', () => {
    expect(at('2027-01-16T08:30:00+01:00')).toMatchObject({ big: 'Today', small: 'polls are open', waiting: 'Voting ends at 2:30 PM. The count starts after that.' })
    expect(at('2027-01-16T14:30:00+01:00')).toMatchObject({ big: '0', small: 'of 37 states in', waiting: 'Voting is over and the count is on. The first results will show here.' })
  })
})

describe('the shapes of the states', () => {
  const points = (d: string) => {
    let [x, y] = [0, 0]
    return [...d.matchAll(/([Ml])([^Mlz]+)/g)].flatMap(([, op, nums]) => {
      const n = [...nums.matchAll(/-?\d+/g)].map(Number)
      return n.flatMap((_, i) => {
        if (i % 2) return []
        x = op === 'M' ? n[i] : x + n[i]
        y = op === 'M' ? n[i + 1] : y + n[i + 1]
        return [[x, y]]
      })
    })
  }
  it('there is one for each of the 36 states and the FCT, in both sizes, and all of it is on the map', () => {
    const codes = Array.from({ length: 37 }, (_, i) => String(i + 1).padStart(2, '0'))
    for (const [set, scale] of [[STATE_SHAPES, 1], [STATE_SHAPES_LARGE, 4]] as const) {
      expect(Object.keys(set).sort()).toEqual(codes)
      for (const c of codes) {
        const p = points(set[c])
        expect(p.length, c).toBeGreaterThan(8)
        expect(p.every(([x, y]) => x >= 0 && y >= 0 && x <= MAP_BOX[0] * scale && y <= MAP_BOX[1] * scale), c).toBe(true)
      }
    }
  })
  it('each is where that state is: Sokoto north-west, Borno north-east, Lagos south-west, Akwa Ibom south, the FCT in the middle', () => {
    const middle = (c: string) => {
      const p = points(STATE_SHAPES[c])
      return [p.reduce((s, q) => s + q[0], 0) / p.length / MAP_BOX[0], p.reduce((s, q) => s + q[1], 0) / p.length / MAP_BOX[1]]
    }
    const [sokoto, borno, lagos, akwaIbom, fct] = ['33', '08', '24', '03', '37'].map(middle)
    expect(sokoto[0] < 0.35 && sokoto[1] < 0.25, String(sokoto)).toBe(true)
    expect(borno[0] > 0.8 && borno[1] < 0.35, String(borno)).toBe(true)
    expect(lagos[0] < 0.15 && lagos[1] > 0.7, String(lagos)).toBe(true)
    expect(akwaIbom[0] > 0.35 && akwaIbom[0] < 0.5 && akwaIbom[1] > 0.85, String(akwaIbom)).toBe(true)
    expect(fct[0] > 0.3 && fct[0] < 0.45 && fct[1] > 0.45 && fct[1] < 0.6, String(fct)).toBe(true)
  })
})
