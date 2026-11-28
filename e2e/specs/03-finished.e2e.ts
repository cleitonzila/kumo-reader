import { waitForPosition } from '../helpers'

describe('a finished book', () => {
  it('a finished book opens again at page 1', async () => {
    await waitForPosition('1 / 10')
  })
})
