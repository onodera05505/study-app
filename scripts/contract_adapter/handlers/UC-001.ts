import { LEARNER, learningWorld } from '../kit/learning'
import { defineHandler } from '../kit/protocol'

export default defineHandler({
  uc: 'UC-001',
  operations: {
    getGlossary: async (line) => {
      const world = await learningWorld()
      world.user(LEARNER.id, LEARNER.name)
      if (line.case === 'ok') {
        const put = world.db.prepare('INSERT INTO glossary (term, brief, topic_id) VALUES (?, ?, ?)')
        put.run('ARP（アドレス解決プロトコル）', 'IP アドレスから MAC アドレスを調べる仕組み。', 418)
        put.run('アローダイアグラム', '作業の順序と所要日数を矢印で表した図。', null)
      }
      return world.send(line, LEARNER)
    },
  },
})
