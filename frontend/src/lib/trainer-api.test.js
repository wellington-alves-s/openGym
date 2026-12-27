import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})), createPasskey: vi.fn() }))

const { api, createPasskey } = await import('./api.js')
const t = await import('./trainer-api.js')

beforeEach(() => api.mockClear())

const lastCall = () => api.mock.calls.at(-1)
const sent = () => JSON.parse(lastCall()[1].body)

describe('trainer side', () => {
  it('lists the students and hands back the array', async () => {
    api.mockResolvedValueOnce({ students: [{ id: 's1' }] })
    expect(await t.listStudents()).toEqual([{ id: 's1' }])
    expect(lastCall()[0]).toBe('/api/trainer/students')
    expect(lastCall()[1]?.method || 'GET').toBe('GET')
  })

  it('creates a student with name, phone and email, and hands back the answer', async () => {
    api.mockResolvedValueOnce({ student: { id: 's1' }, code: 'AAAA-BBBB-CCCC' })
    const r = await t.createStudent({ name: 'Bo', phone: '555', email: 'bo@example.com' })
    expect(r).toEqual({ student: { id: 's1' }, code: 'AAAA-BBBB-CCCC' })
    expect(lastCall()[0]).toBe('/api/trainer/students')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ name: 'Bo', phone: '555', email: 'bo@example.com' })
  })

  it('makes a new invite for one student', async () => {
    api.mockResolvedValueOnce({ code: 'AAAA-BBBB-CCCC' })
    expect(await t.newInvite('s1')).toBe('AAAA-BBBB-CCCC')
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/invite')
    expect(lastCall()[1].method).toBe('POST')
  })

  it('removes and unlinks a student', async () => {
    await t.removeStudent('s1')
    expect(lastCall()[0]).toBe('/api/trainer/students/s1')
    expect(lastCall()[1].method).toBe('DELETE')
    await t.unlinkStudent('s1')
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/unlink')
    expect(lastCall()[1].method).toBe('POST')
  })

  it('encodes an id so it stays one path segment', async () => {
    await t.newInvite('a/b?c')
    expect(lastCall()[0]).toBe('/api/trainer/students/a%2Fb%3Fc/invite')
  })
})

describe('the food diary', () => {
  it('reads and sends the student’s own, and reads a student’s month for the trainer', async () => {
    await t.myDiary()
    expect(lastCall()[0]).toBe('/api/student/diary')
    await t.myDiaryMonth('2026-12')
    expect(lastCall()[0]).toBe('/api/student/diary/2026-12')
    await t.putDiary([{ kind: 'day' }])
    expect(lastCall()[0]).toBe('/api/student/diary')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ changes: [{ kind: 'day' }] })
    await t.getStudentDiary('a/b', '2026-12')
    expect(lastCall()[0]).toBe('/api/trainer/students/a%2Fb/diary/2026-12')
  })
})

describe('following a student', () => {
  it('reads the data copy, the engagement and the notes, and names a media path', async () => {
    await t.getStudentData('a/b')
    expect(lastCall()[0]).toBe('/api/trainer/students/a%2Fb/data')
    await t.getEngagement()
    expect(lastCall()[0]).toBe('/api/trainer/engagement')
    await t.getNotes('s1')
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/notes')
    expect(t.studentMediaPath('a/b', 'ff00')).toBe('/api/trainer/students/a%2Fb/media/ff00')
  })

  it('saves the notes, the student and the trainer profile', async () => {
    await t.saveNotes('s1', 'bad knee', 2)
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/notes')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ text: 'bad knee', _rev: 2 })
    await t.updateStudent('s1', { inactive: true })
    expect(lastCall()[0]).toBe('/api/trainer/students/s1')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ inactive: true })
    await t.getTrainerProfile()
    expect(lastCall()[0]).toBe('/api/trainer/me')
    expect(lastCall()[1]?.method || 'GET').toBe('GET')
    await t.saveTrainerProfile({ whatsapp: '123' })
    expect(lastCall()[0]).toBe('/api/trainer/me')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ whatsapp: '123' })
  })
})

describe('joining as a student', () => {
  it('asks what an invite is for', async () => {
    api.mockResolvedValueOnce({ trainerName: 'Di', studentName: 'Bo', shares: ['workouts'] })
    expect((await t.joinInfo('AB-12')).trainerName).toBe('Di')
    expect(lastCall()[0]).toBe('/api/join/AB-12')
    expect(lastCall()[1]?.method || 'GET').toBe('GET')
  })

  it('encodes the code in the path', async () => {
    await t.joinInfo('A B/1')
    expect(lastCall()[0]).toBe('/api/join/A%20B%2F1')
  })

  it('joins by password with the name, password and consent, and hands back the user', async () => {
    api.mockResolvedValueOnce({ user: { id: 's1', role: 'student' } })
    const consent = { measures: true, photos: false, diet: false }
    expect(await t.joinWithPassword('AB-12', { name: 'Bo', password: 'correct horse', consent })).toEqual({ id: 's1', role: 'student' })
    expect(lastCall()[0]).toBe('/api/join/AB-12/password')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ name: 'Bo', password: 'correct horse', consent })
  })
})

describe('student side', () => {
  it('reads the trainer', async () => {
    api.mockResolvedValueOnce({ trainer: { name: 'Di' }, since: 1, consent: {} })
    expect((await t.myTrainer()).trainer.name).toBe('Di')
    expect(lastCall()[0]).toBe('/api/student/trainer')
  })

  it('sets the consent with the three flags', async () => {
    await t.setConsent({ measures: true, photos: false, diet: true })
    expect(lastCall()[0]).toBe('/api/student/consent')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ measures: true, photos: false, diet: true })
  })

  it('leaves the trainer', async () => {
    await t.leaveTrainer()
    expect(lastCall()[0]).toBe('/api/student/unlink')
    expect(lastCall()[1].method).toBe('POST')
  })
})

describe('owner side', () => {
  it('lists the trainers and hands back the array', async () => {
    api.mockResolvedValueOnce({ trainers: [{ id: 't1' }] })
    expect(await t.listTrainers()).toEqual([{ id: 't1' }])
    expect(lastCall()[0]).toBe('/api/admin/trainers')
  })

  it('approves and rejects by id', async () => {
    await t.approveTrainer('t1')
    expect(lastCall()[0]).toBe('/api/admin/trainer/approve')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ id: 't1' })
    await t.rejectTrainer('t1')
    expect(lastCall()[0]).toBe('/api/admin/trainer/reject')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ id: 't1' })
  })

  it('switches trainer mode on or off for an account', async () => {
    await t.setTrainerMode('u1', true)
    expect(lastCall()[0]).toBe('/api/admin/user/trainer')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ id: 'u1', on: true })
    await t.setTrainerMode('u1', false)
    expect(sent()).toEqual({ id: 'u1', on: false })
  })
})

describe('joining with a passkey', () => {
  it('asks for options with the name, makes the passkey, and sends it with the consent', async () => {
    const consent = { measures: false, photos: true, diet: false }
    api.mockResolvedValueOnce({ cid: 'c1', options: { challenge: 'x' } })
    api.mockResolvedValueOnce({ user: { id: 's1', role: 'student' } })
    createPasskey.mockResolvedValueOnce({ id: 'cred' })
    expect(await t.joinWithPasskey('AB-12', { name: 'Bo', consent })).toEqual({ id: 's1', role: 'student' })
    expect(api.mock.calls.at(-2)[0]).toBe('/api/join/AB-12/options')
    expect(JSON.parse(api.mock.calls.at(-2)[1].body)).toEqual({ name: 'Bo' })
    expect(createPasskey).toHaveBeenCalledWith({ challenge: 'x' })
    expect(lastCall()[0]).toBe('/api/join/AB-12/verify')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ cid: 'c1', credential: { id: 'cred' }, consent })
  })

  it('stops when the prompt is closed, sending nothing more', async () => {
    api.mockResolvedValueOnce({ cid: 'c1', options: {} })
    createPasskey.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }))
    await expect(t.joinWithPasskey('AB-12', { name: 'Bo', consent: {} })).rejects.toThrow()
    expect(lastCall()[0]).toBe('/api/join/AB-12/options')
  })
})

describe('the plan a student reads', () => {
  it('asks for the version, then for the plan', async () => {
    api.mockResolvedValueOnce({ v: 3 })
    expect(await t.studentRxRev()).toEqual({ v: 3 })
    expect(lastCall()[0]).toBe('/api/student/rx/rev')
    api.mockResolvedValueOnce({ v: 3, at: 1, note: '', bundle: {} })
    expect((await t.studentRx()).v).toBe(3)
    expect(lastCall()[0]).toBe('/api/student/rx')
  })
})

describe('the plan a trainer prescribes', () => {
  it('reads the draft and the versions', async () => {
    api.mockResolvedValueOnce({ rx: { _rev: 2 } })
    expect(await t.getRx('s1')).toEqual({ rx: { _rev: 2 } })
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/rx')
    expect(lastCall()[1]?.method || 'GET').toBe('GET')
  })

  it('saves the draft, publishes and restores, each with the revision it last saw', async () => {
    const bundle = { opengym_plan: 1, unit: 'kg', week: {}, routines: [], customEx: [] }
    const program = { start: null, phases: [{ id: 'p1', name: '', weeks: 4, bundle }] }
    await t.saveRxDraft('s1', program, 2)
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/rx/draft')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ program, _rev: 2 })
    api.mockResolvedValueOnce({ rx: { _rev: 4 }, v: 1 })
    expect((await t.publishRx('s1', 'week one', 3)).v).toBe(1)
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/rx/publish')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ note: 'week one', _rev: 3 })
    await t.restoreRx('s1', 1, 4)
    expect(lastCall()[0]).toBe('/api/trainer/students/s1/rx/restore')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ v: 1, _rev: 4 })
  })

  it('lets a 409 through with the current plan on it', async () => {
    api.mockRejectedValueOnce(Object.assign(new Error('the plan changed elsewhere'), { status: 409, data: { code: 'conflict', rx: { _rev: 9 } } }))
    await expect(t.saveRxDraft('s1', {}, 1)).rejects.toMatchObject({ status: 409, data: { rx: { _rev: 9 } } })
  })
})

describe('the trainer models', () => {
  const bundle = { opengym_plan: 1, unit: 'kg', week: {}, routines: [], customEx: [] }

  it('lists, reads, creates and deletes, with the id as one path segment', async () => {
    api.mockResolvedValueOnce({ models: [{ id: 'm1' }] })
    expect(await t.listModels()).toEqual([{ id: 'm1' }])
    expect(lastCall()[0]).toBe('/api/trainer/models')
    api.mockResolvedValueOnce({})
    expect(await t.listModels()).toEqual([])
    api.mockResolvedValueOnce({ model: { id: 'a/b' } })
    expect(await t.getModel('a/b')).toEqual({ model: { id: 'a/b' } })
    expect(lastCall()[0]).toBe('/api/trainer/models/a%2Fb')
    await t.createModel({ name: 'Month 1', bundle })
    expect(lastCall()[0]).toBe('/api/trainer/models')
    expect(lastCall()[1].method).toBe('POST')
    expect(sent()).toEqual({ name: 'Month 1', bundle })
    await t.deleteModel('m1')
    expect(lastCall()[0]).toBe('/api/trainer/models/m1')
    expect(lastCall()[1].method).toBe('DELETE')
  })

  it('saves a model with the revision it last saw, and lets a 409 through with the current model', async () => {
    await t.saveModel('m1', { name: 'Month 2', _rev: 1 })
    expect(lastCall()[0]).toBe('/api/trainer/models/m1')
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ name: 'Month 2', _rev: 1 })
    await t.saveModel('m1', { bundle, _rev: 2 })
    expect(sent()).toEqual({ bundle, _rev: 2 })
    api.mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409, data: { code: 'conflict', model: { _rev: 5 } } }))
    await expect(t.saveModel('m1', { bundle, _rev: 2 })).rejects.toMatchObject({ status: 409, data: { model: { _rev: 5 } } })
  })
})

describe('diet plans', () => {
  const plan = { until: null, note: '', menus: [] }
  it.each([
    ['getDiet', ['a/b'], 'GET', '/api/trainer/students/a%2Fb/diet'],
    ['saveDietDraft', ['s1', plan, 3], 'PUT', '/api/trainer/students/s1/diet/draft', { plan, _rev: 3 }],
    ['publishDiet', ['s1', 'hi', 3], 'POST', '/api/trainer/students/s1/diet/publish', { note: 'hi', _rev: 3 }],
    ['restoreDiet', ['s1', 2, 3], 'POST', '/api/trainer/students/s1/diet/restore', { v: 2, _rev: 3 }],
    ['getDietVersion', ['s1', 2], 'GET', '/api/trainer/students/s1/diet/versions/2'],
    ['getDietModel', ['m/1'], 'GET', '/api/trainer/diet-models/m%2F1'],
    ['createDietModel', [{ name: 'A', plan }], 'POST', '/api/trainer/diet-models', { name: 'A', plan }],
    ['saveDietModel', ['m1', { name: 'A', plan, _rev: 4 }], 'PUT', '/api/trainer/diet-models/m1', { name: 'A', plan, _rev: 4 }],
    ['deleteDietModel', ['m1'], 'DELETE', '/api/trainer/diet-models/m1'],
  ])('%s', async (name, args, method, path, body) => {
    await t[name](...args)
    expect(lastCall()[0]).toBe(path)
    expect(lastCall()[1]?.method || 'GET').toBe(method)
    if (body) expect(sent()).toEqual(body)
  })

  it('lists the diet models as an array', async () => {
    api.mockResolvedValueOnce({ models: [{ id: 'm1' }] })
    expect(await t.listDietModels()).toEqual([{ id: 'm1' }])
    expect(lastCall()[0]).toBe('/api/trainer/diet-models')
  })
})

describe('the food bank', () => {
  const doc = (rev, ...names) => ({ _rev: rev, foods: names.map(n => ({ id: n })), measures: {} })
  const add = n => d => ({ ...d, foods: [...d.foods, { id: n }] })
  const conflict = current => Object.assign(new Error('conflict'), { status: 409, data: { code: 'conflict', doc: current } })

  it('reads and writes the document itself', async () => {
    api.mockResolvedValueOnce({ doc: doc(1, 'a') })
    expect(await t.getFoods()).toEqual(doc(1, 'a'))
    api.mockResolvedValueOnce({ doc: doc(2, 'a') })
    expect(await t.saveFoods(doc(1, 'a'))).toEqual(doc(2, 'a'))
    expect(lastCall()[1].method).toBe('PUT')
    expect(sent()).toEqual({ doc: doc(1, 'a') })
  })

  it('a 409 applies the change again on the document it carries, and no food is lost', async () => {
    api.mockResolvedValueOnce({ doc: doc(1, 'a') })
      .mockRejectedValueOnce(conflict(doc(2, 'a', 'theirs')))
      .mockImplementationOnce(async (path, opts) => JSON.parse(opts.body))
    expect(await t.changeFoods(add('mine'))).toEqual(doc(2, 'a', 'theirs', 'mine'))
    expect(api).toHaveBeenCalledTimes(3)
  })

  it('reads again when the 409 carries no document, and gives up after a second one', async () => {
    api.mockResolvedValueOnce({ doc: doc(1) })
      .mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409 }))
      .mockResolvedValueOnce({ doc: doc(2, 'theirs') })
      .mockRejectedValueOnce(conflict(doc(3)))
    await expect(t.changeFoods(add('mine'))).rejects.toMatchObject({ status: 409 })
    expect(api).toHaveBeenCalledTimes(4)
    expect(sent()).toEqual({ doc: doc(2, 'theirs', 'mine') })
  })

  it('hands on any other refusal', async () => {
    api.mockResolvedValueOnce({ doc: doc(1) }).mockRejectedValueOnce(Object.assign(new Error('no'), { status: 400, data: { code: 'too-big' } }))
    await expect(t.changeFoods(add('x'))).rejects.toMatchObject({ data: { code: 'too-big' } })
    expect(api).toHaveBeenCalledTimes(2)
  })
})
