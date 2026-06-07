tasks for now

- migrate to react native

- google auth

- blacklist
- friends (better than original)
- sorting in lobby
- best players list

- ## personal settings
  - sounds and vibration
- emojis

- update stack

====
BUGS

- back on phone ends game in different states
- cant tap on cells
- when player misses turn, name highlinghting doesnt change for opponent

====
IDEAS

- many definitions, may be slang

====
LINKS AND COMMANDS
https://github.com/hariseldon1267/nouns
https://nouns-o6rq.onrender.com/

# Pull words from production to local (main use case)

PRODUCTION_MONGODB_URI="mongodb+srv://..." npx ts-node scripts/word-sync/pullFromProd.ts

npx playwright test e2e/basic.spec.ts --ui
MONGODB_URI="<your-production-mongodb-uri>" npx ts-node migrateUserNames.ts

====
DONE
✅ show player's country
✅ word definitions
✅ after game - tell that opponent quit
✅ show submitted word in the grid
✅ cancel invitation
✅ own stats in lobby and in game

- admin side
  ✅ users
  ✅ words
  ✅ user name
  ✅ +-100 rating invite
  ✅ show definition before submit
  ✅ show "—-" when player missed turn
  ✅ end game on 2 turn passes (in a row or just 2 overall per player)
