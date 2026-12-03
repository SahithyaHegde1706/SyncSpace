import bcrypt from 'bcryptjs'
import { HydratedDocument, model, Schema } from 'mongoose'

export interface UserFields {
  name: string
  email: string
  password: string
  avatar?: string
  bio?: string
  createdAt: Date
  updatedAt: Date
}

export type UserDocument = HydratedDocument<UserFields>

const userSchema = new Schema<UserFields>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      maxlength: 254,
    },
    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },
    avatar: {
      type: String,
      trim: true,
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true },
)

userSchema.pre('save', async function hashPassword() {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 12)
  }
})

userSchema.set('toJSON', {
  transform(_document, returnedObject) {
    delete (returnedObject as unknown as Record<string, unknown>).password
    return returnedObject
  },
})

const User = model<UserFields>('User', userSchema)

export default User
