import mongoose, { Document, Schema } from "mongoose"
import bcrypt from "bcrypt"

export interface IUser extends Document {
  email: string
  userName: string
  password: string
  wins: number
  draws: number
  losses: number
  rating: number
  role: "user" | "admin"
}

const userSchema = new Schema<IUser>({
  email: {
    type: String,
    required: true,
    unique: true
  },
  userName: {
    type: String,
    required: true,
    unique: true,
    minlength: 3,
    maxlength: 20,
    match: /^[a-zA-Z0-9_]+$/
  },
  password: {
    type: String,
    required: true
  },
  wins: {
    type: Number,
    default: 0
  },
  draws: {
    type: Number,
    default: 0
  },
  losses: {
    type: Number,
    default: 0
  },
  rating: {
    type: Number,
    default: 1000
  },
  role: {
    type: String,
    enum: ["user", "admin"],
    default: "user"
  }
})

// Hash the password before saving the user
userSchema.pre("save", async function (next) {
  if (this.isModified("password")) {
    this.password = await bcrypt.hash(this.password, 10)
  }
  next()
})

const User = mongoose.model<IUser>("User", userSchema)

export default User
