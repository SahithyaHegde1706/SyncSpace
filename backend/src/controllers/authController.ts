import type { RequestHandler } from 'express'
import type { ParamsDictionary } from 'express-serve-static-core'
import User from '../models/User.js'

interface SignupBody {
  name?: unknown
  email?: unknown
  password?: unknown
}

interface SignupResponse {
  success: true
  message: string
  user: {
    id: string
    name: string
    email: string
  }
}

interface ErrorResponse {
  success: false
  message: string
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const signup: RequestHandler<
  ParamsDictionary,
  SignupResponse | ErrorResponse,
  SignupBody
> = async (request, response) => {
  const body = request.body

  if (typeof body !== 'object' || body === null) {
    response.status(400).json({ success: false, message: 'Name, email, and password are required.' })
    return
  }

  const { name, email, password } = body

  if (
    typeof name !== 'string' ||
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    !name.trim() ||
    !email.trim() ||
    !password
  ) {
    response.status(400).json({ success: false, message: 'Name, email, and password are required.' })
    return
  }

  const normalizedEmail = email.trim().toLowerCase()

  if (!emailPattern.test(normalizedEmail)) {
    response.status(400).json({ success: false, message: 'Enter a valid email address.' })
    return
  }

  if (password.length < 8) {
    response.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' })
    return
  }

  try {
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
    })

    response.status(201).json({
      success: true,
      message: 'Account created successfully',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    })
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      response.status(409).json({ success: false, message: 'Email already registered.' })
      return
    }

    console.error('Signup failed:', error)
    response.status(500).json({ success: false, message: 'Unable to create account right now.' })
  }
}
