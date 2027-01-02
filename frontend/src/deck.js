// The items you were looking through, so the item page can flip to the next one.
let deck = []
export const setDeck = items => { deck = items }
export const getDeck = id => (deck.some(item => item.id === Number(id)) ? deck : [])
