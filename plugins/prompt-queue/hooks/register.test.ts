import { expect, mock, test } from 'claude-code/testing'

// the kit's bottom: what the engine itself answers beneath the plugin
let clock: ReturnType<typeof mock.clock>
// the main prompt box, as $.prompt.read and $.prompt.fill see it
const box = { text: '' }
const boot = (on: Parameters<Parameters<typeof test>[1]>[1], entries?: Record<string, unknown>, sessionId = 's1', root = '/proj') => {
  const sent: string[] = []
  mock.store(on, entries)
  clock = mock.clock(on)
  on('command.register', async (_$, e) => ({ value: { command: e.name } }) as never)
  on('turn.complete', async () => ({ text: '' }))
  on('prompt.submit', async (_$, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('session.start', async (_$, e) => ({ cwd: e.cwd }))
  on('ui.close', async () => ({ value: undefined }) as never)
  on('ui.focus', async () => ({}) as never)
  on('session.id', async () => ({ value: sessionId }) as never)
  on('session.root', async () => ({ value: root }) as never)
  box.text = ''
  on('prompt.read', async () => ({ value: { text: box.text, cursor: box.text.length } }) as never)
  on('prompt.fill', async (_$, e) => {
    box.text = e.mode === 'append' ? box.text + e.text : e.text
    return { isFilled: true } as never
  })
  return sent
}

// type into the prompt box, then press the band's Add
const queue = async (ui: { press: (q: { key: string }) => Promise<unknown> }, text: string) => {
  box.text = text
  await ui.press({ key: 'add' })
}

const SURFACES = ['terminal', 'desktop'] as const

const band = (surface: (typeof SURFACES)[number]) =>
  ({
    plugin: 'prompt-queue',
    surface,
    component: 'AbovePrompt',
    requestId: 'band',
    props: { hasSurvey: false, isWorking: false, maxRows: 30, bodyColumns: 100 },
  }) as never

const turnDone = { reason: 'answer', answer: '', durationMs: 1, isAborted: false, turnId: 't1' } as never
const started = { cwd: '/', surface: null, isInteractive: true } as never

for (const surface of SURFACES) {
  test(`${surface}: Add cuts the prompt box text into a new card`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))

    await queue(ui, 'write the docs')

    expect(await ui.find({ text: /write the docs/ })).toBeDefined()
    expect(box.text).toBe('') // cut, not copied
    // empty input is ignored
    await queue(ui, '   ')
    expect(JSON.stringify(await ui.drawn())).not.toContain('"   "')
  })

  test(`${surface}: send submits the prompt as the user and removes the card`, async ($, on) => {
    const sent = boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'run the tests')

    const go = await ui.find({ type: 'Button', text: '➤' })
    expect(go?.key).toMatch(/^send-/)
    await ui.press({ key: go!.key! })

    expect(sent).toEqual(['run the tests'])
    expect(await ui.find({ text: /run the tests/ })).toBeUndefined()
  })

  test(`${surface}: delete removes a card without sending`, async ($, on) => {
    const sent = boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'throw me away')

    const del = await ui.find({ type: 'Button', text: '✕' })
    await ui.press({ key: del!.key! })

    expect(sent).toEqual([])
    expect(await ui.find({ text: /throw me away/ })).toBeUndefined()
  })

  test(`${surface}: down moves a card below its neighbour`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'first one')
    await queue(ui, 'second one')

    const before = JSON.stringify(await ui.drawn())
    expect(before.indexOf('first one')).toBeLessThan(before.indexOf('second one'))

    const down = await ui.find({ type: 'Button', text: '↓' })
    await ui.press({ key: down!.key! })

    const after = JSON.stringify(await ui.drawn())
    expect(after.indexOf('second one')).toBeLessThan(after.indexOf('first one'))
  })

  test(`${surface}: up moves a card exactly one place, not to the top`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    for (const [i, t] of ['aaa', 'bbb', 'ccc'].entries()) await queue(ui, t)

    const ups = (await ui.findAll?.({ type: 'Button', text: '↑' })) ?? []
    const third = ups[2] ?? (await ui.find({ type: 'Button', text: '↑' }))
    await ui.press({ key: third!.key! })

    const out = JSON.stringify(await ui.drawn())
    const order = ['aaa', 'bbb', 'ccc'].map(t => out.indexOf(t))
    expect(order[0]).toBeLessThan(order[2])
    expect(order[2]).toBeLessThan(order[1])
  })

  test(`${surface}: top jumps a card to the front; the first card has no top button`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    for (const [i, t] of ['aaa', 'bbb', 'ccc'].entries()) await queue(ui, t)

    const tops = await ui.findAll({ type: 'Button', text: '⇈' })
    expect(tops).toHaveLength(2) // cards 2 and 3 only
    await ui.press({ key: tops[1].key! }) // the third card

    const out = JSON.stringify(await ui.drawn())
    const order = ['ccc', 'aaa', 'bbb'].map(t => out.indexOf(t))
    expect(order[0]).toBeLessThan(order[1])
    expect(order[1]).toBeLessThan(order[2])
    // still three cards, and the new first card has no top button, so two remain
    expect(await ui.findAll({ type: 'Button', text: '⇈' })).toHaveLength(2)
  })

  test(`${surface}: edit puts the card in the prompt box, Save writes it back`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'old wording')

    const edit = await ui.find({ type: 'Button', text: '✎' })
    await ui.press({ key: edit!.key! })
    expect(box.text).toBe('old wording')
    expect(await ui.find({ type: 'Button', text: /Save card/ })).toBeDefined()

    box.text = 'new wording'
    await ui.press({ key: 'add' })

    expect(await ui.find({ text: /new wording/ })).toBeDefined()
    expect(await ui.find({ text: /old wording/ })).toBeUndefined()
    expect(box.text).toBe('')
    expect(await ui.find({ type: 'Button', text: /Add prompt/ })).toBeDefined()
  })

  test(`${surface}: edit leaves a draft in the prompt box alone`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'a card')
    box.text = 'my half-typed draft'

    const edit = await ui.find({ type: 'Button', text: '✎' })
    await ui.press({ key: edit!.key! })

    expect(box.text).toBe('my half-typed draft')
    expect(await ui.find({ type: 'Button', text: /Save card/ })).toBeUndefined()
  })

  test(`${surface}: cancel ends the edit and clears the prompt box`, async ($, on) => {
    boot(on)
    await $.session.start(started)
    const ui = await $.ui.mount(band(surface))
    await queue(ui, 'keep me')
    const edit = await ui.find({ type: 'Button', text: '✎' })
    await ui.press({ key: edit!.key! })
    await ui.press({ key: 'cancel' })

    expect(box.text).toBe('')
    expect(await ui.find({ text: /keep me/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: /Add prompt/ })).toBeDefined()
  })
}

const text = async (ui: { find: (q: { key: string }) => Promise<{ text?: string } | undefined> }, key: string) =>
  (await ui.find({ key }))?.text ?? ''

test('auto-send off: a finished turn leaves the queue alone', async ($, on) => {
  const sent = boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'later')

  await $.turn.complete(turnDone)
  await clock.advance(60_000)

  expect(sent).toEqual([])
})

test('auto-send: on counts down visibly, then sends the first prompt', async ($, on) => {
  const sent = boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'one')
  await queue(ui, 'two')
  await ui.press({ key: 'auto' })
  expect(await text(ui, 'auto')).toContain('On')

  await $.turn.complete(turnDone)
  expect(await ui.find({ key: 'cdcancel' })).toBeDefined()
  expect(JSON.stringify(await ui.drawn())).toContain('⏱ 5')

  await clock.advance(2000)
  expect(JSON.stringify(await ui.drawn())).toContain('⏱ 3')
  expect(sent).toEqual([])

  await clock.advance(3000)
  expect(sent).toEqual(['one'])
  expect(await ui.find({ key: 'cdcancel' })).toBeUndefined()
  expect(await ui.find({ text: /1\. one/ })).toBeUndefined()
  expect(await ui.find({ text: /1\. two/ })).toBeDefined()
})

test('auto-send: Cancel stops the pending send and turns auto-send off', async ($, on) => {
  const sent = boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'one')
  await ui.press({ key: 'auto' })
  await $.turn.complete(turnDone)
  await clock.advance(2000)

  await ui.press({ key: 'cdcancel' })
  await clock.advance(30_000)

  expect(sent).toEqual([])
  expect(await ui.find({ key: 'cdcancel' })).toBeUndefined()
  expect(await text(ui, 'auto')).toContain('Off')
  expect(await ui.find({ text: /1\. one/ })).toBeDefined()
})

test('auto-send: the count is its own setting, and one press of the switch turns it off', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  expect(await text(ui, 'limit')).toContain('send 3 ▾')
  await ui.press({ key: 'limit' })
  expect(await text(ui, 'limit')).toContain('send 5 ▾')

  await ui.press({ key: 'auto' })
  expect(await text(ui, 'limit')).toContain('5 left')
  await ui.press({ key: 'auto' }) // a single press turns it off, whatever the count
  expect(await text(ui, 'auto')).toContain('Off')
  expect(await text(ui, 'limit')).toContain('send 5 ▾')
})

test('auto-send: hovering the count or the delay offers every choice to pick directly', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  await ui.press({ key: 'lim-10' })
  expect(await text(ui, 'limit')).toContain('send 10 ▾')
  await ui.press({ key: 'lim--1' })
  expect(await text(ui, 'limit')).toContain('send ∞ ▾')

  await ui.press({ key: 'dly-30' })
  expect(await text(ui, 'delay')).toContain('30s')

  // while on, picking a count resets what is left
  await ui.press({ key: 'auto' })
  await ui.press({ key: 'lim-2' })
  expect(await text(ui, 'limit')).toContain('2 left')
})

test('long prompts are not cut short on the desktop, where text is narrower than a cell', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  const long = 'word '.repeat(14).trim() // 69 characters
  await queue(ui, long)

  expect(JSON.stringify(await ui.drawn())).not.toContain('…')
})

test('auto-send: stops by itself once the count is used up', async ($, on) => {
  const sent = boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  for (const [i, t] of ['a', 'b', 'c'].entries()) await queue(ui, t)
  await ui.press({ key: 'limit' }) // 5
  await ui.press({ key: 'limit' }) // 10
  await ui.press({ key: 'limit' }) // no limit
  await ui.press({ key: 'limit' }) // 1
  expect(await text(ui, 'limit')).toContain('send 1 ▾')
  await ui.press({ key: 'auto' })

  await $.turn.complete(turnDone)
  await clock.advance(5000)
  expect(sent).toEqual(['a'])
  expect(await text(ui, 'auto')).toContain('Off')

  await $.turn.complete(turnDone)
  await clock.advance(60_000)
  expect(sent).toEqual(['a'])
})

test('auto-send: an aborted turn does not start a countdown', async ($, on) => {
  const sent = boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'one')
  await ui.press({ key: 'auto' })

  await $.turn.complete({ reason: 'aborted', answer: '', durationMs: 1, isAborted: true, turnId: 't2' } as never)
  await clock.advance(60_000)

  expect(sent).toEqual([])
  expect(await ui.find({ key: 'cdcancel' })).toBeUndefined()
})

test('moving a card lights it up with an arrow, then the highlight fades away', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'first')
  await queue(ui, 'second')

  const down = await ui.find({ type: 'Button', text: '↓' })
  await ui.press({ key: down!.key! })
  expect(JSON.stringify(await ui.drawn())).toContain('"↓ ","2",". ","first"')

  await clock.advance(1000)
  const after = JSON.stringify(await ui.drawn())
  expect(after).not.toContain('"↓ ","2"')
  expect(after).toContain('"","2",". ","first"')
})

test('hover mode: the icons are in the card but hidden until the pointer is over it', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'hover me')

  // the card's icon strip floats over its corner and starts hidden
  const stripHidden = async () => /"position":"absolute","top":0,"right":0,"display":"none"/.test(JSON.stringify(await ui.drawn()))
  expect(await stripHidden()).toBe(true)

  await ui.press({ key: 'hov' }) // hover mode off: card icons always shown
  expect(await stripHidden()).toBe(false)
})

test('every button has a tooltip that is hidden until the pointer is over it', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'one')
  await queue(ui, 'two')

  const drawn = JSON.stringify(await ui.drawn())
  for (const name of ['auto-send after each reply', 'previous page', 'next page', 'band height', 'columns', 'card color', 'to top', 'up one', 'down one', 'edit', 'send now', 'delete']) {
    expect(drawn).toContain(`"${name}"`)
  }
  // a tip is a floating popup a hover reveals: out of the flow, so showing it moves nothing
  expect(drawn).toMatch(/"position":"absolute","top":1,"left":0,"display":"none"[^}]*\},"hover":\{"display":"flex"\},"children":\[\{"type":"Text","props":\{"color":"#ffffff","wrap":"truncate-end"\},"children":\["auto-send after each reply"/)
  // card tips float under the card buttons, in the gap between cards, header tips on the right open leftwards
  expect(drawn).toMatch(/"position":"absolute","top":1,"right":0[^\]]*"delete"/)
  expect(drawn).toMatch(/"position":"absolute","top":1,"right":0[^\]]*"next page"/)
})

test('the queue survives a restart through the store', async ($, on) => {
  boot(on, { 'items@/proj': [{ id: 'a', text: 'saved earlier' }] })
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  expect(await ui.find({ text: /saved earlier/ })).toBeDefined()
})

test('a survey on screen: the band yields', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const props = { hasSurvey: true, isWorking: false, maxRows: 30, bodyColumns: 100 }
  const drawn = await $.ui
    .mount({ plugin: 'prompt-queue', surface: 'desktop', component: 'AbovePrompt', props } as never)
    .then(ui => ui.find({ key: 'add' }))
    .catch(() => undefined)

  expect(drawn).toBeUndefined()
})

test('threads of the same project share one queue', async ($, on) => {
  boot(on, { 'items@/proj': [{ id: 'a', text: 'shared prompt' }] }, 'another-thread', '/proj')
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  expect(await ui.find({ text: /shared prompt/ })).toBeDefined()
})

test('a different project has its own queue', async ($, on) => {
  boot(on, { 'items@/proj': [{ id: 'a', text: 'shared prompt' }] }, 's1', '/other-project')
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  expect(await ui.find({ text: /shared prompt/ })).toBeUndefined()
})

test('queues saved by older versions join the project queue: the old shared one and this thread own', async ($, on) => {
  boot(on, { items: [{ id: 'a', text: 'old shared queue' }], 'items:s1': [{ id: 'b', text: 'this thread queue' }] }, 's1', '/proj')
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))

  expect(await ui.find({ text: /old shared queue/ })).toBeDefined()
  expect(await ui.find({ text: /this thread queue/ })).toBeDefined()
})

test('the settings are always shown, with no ⋯ menu', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  const drawn = JSON.stringify(await ui.drawn())

  for (const key of ['size', 'cols', 'hov', 'tone', 'where']) expect(await ui.find({ key })).toBeDefined()
  expect(await ui.find({ key: 'more' })).toBeUndefined()
  expect(drawn).toMatch(/"key":"settings","flexDirection":"row","alignItems":"center","gap":1\},"children":\[\{"type":"Box","props":\{"key":"tip-size"/)
})

test('at band height L the Add row gets its own row and the controls go on a second row', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  const twoRows = async () => /^\{"type":"Box","props":\{"flexDirection":"column"\},"children":\[\{"type":"Box","props":\{"flexDirection":"column"\},"children":\[\{"type":"Box","props":\{"flexGrow":1/.test(JSON.stringify(await ui.drawn()))

  expect(await twoRows()).toBe(false) // M: one row
  await ui.press({ key: 'size' }) // L
  expect(await twoRows()).toBe(true)
})

test('Add with an empty prompt box queues nothing', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, '   ')

  expect(await ui.find({ type: 'Button', text: '✕' })).toBeUndefined()
})

test('the count and delay menus pop up over the band, so opening them moves nothing', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  const drawn = JSON.stringify(await ui.drawn())

  expect(drawn).toMatch(/"position":"absolute","top":1,"left":0,"display":"none"[^}]*\},"hover":\{"display":"flex"\},"children":\[\{"type":"Text","props":\{"color":"#ffffff"\},"children":\["send"/)
  expect(drawn).toMatch(/"position":"absolute","top":1,"left":0,"display":"none"[^}]*\},"hover":\{"display":"flex"\},"children":\[\{"type":"Text","props":\{"color":"#ffffff"\},"children":\["wait"/)
})

test('cards start as frosted glass on the desktop, and solid on the terminal', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const desk = await $.ui.mount(band('desktop'))
  await queue(desk, 'glassy')
  expect(JSON.stringify(await desk.drawn())).toContain('"backgroundColor":"rgba(255,255,255,0.11)"')

  const term = await $.ui.mount(band('terminal'))
  expect(JSON.stringify(await term.drawn())).toContain('"backgroundColor":"#2f2f33"')
})

test('popups wear the card color: frosted for glass, lighter for a solid color', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  expect(JSON.stringify(await ui.drawn())).toContain('"backgroundColor":"rgba(62,62,68,0.96)"')

  await ui.press({ key: 'tone' }) // the first solid color, #3a2e28
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).not.toContain('rgba(62,62,68,0.96)')
  expect(drawn).toMatch(/"position":"absolute","top":1,"left":0,"display":"none"[^}]*"backgroundColor":"#[0-9a-f]{6}"\},"hover"/)
})

test('cards have no border', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const ui = await $.ui.mount(band('desktop'))
  await queue(ui, 'no frame')
  expect(JSON.stringify(await ui.drawn())).not.toContain('"borderStyle"')
})

test('the /queue reply says which version is running', async ($, on) => {
  boot(on)
  await $.session.start(started)
  const out = await $.command.run({ command: 'queue', args: '' } as never)
  expect(out.text).toMatch(/\(v\d+\.\d+\.\d+\)/)
})
