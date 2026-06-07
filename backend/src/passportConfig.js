const passport = require("passport")
const LocalStrategy = require("passport-local").Strategy
const bcrypt = require("bcrypt")

const User = require("../models/User").default

passport.use(
  new LocalStrategy(
    {
      usernameField: "email",
      passwordField: "password"
    },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email: email })
        if (!user) {
          return done(null, false, { message: "Incorrect email." })
        }
        if (!(await bcrypt.compare(password, user.password))) {
          return done(null, false, { message: "Incorrect password." })
        }
        return done(null, user)
      } catch (e) {
        done(e)
      }
    }
  )
)

// No serialize/deserialize: auth is token-based (no server-side session).
// The LocalStrategy above is used only to verify credentials on /login.
