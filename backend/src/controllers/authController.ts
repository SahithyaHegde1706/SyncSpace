import type { RequestHandler } from 'express'
import type { ParamsDictionary } from 'express-serve-static-core'
import bcrypt from 'bcryptjs'
import jwt, { type SignOptions } from 'jsonwebtoken'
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

interface LoginResponse {
  success: true
  message: string
  token: string
  user: {
    id: string
    name: string
    email: string
  }
}

interface CurrentUserResponse {
  success: true
  user: {
    id: string
    name: string
    email: string
    avatar: string | null
    bio: string | null
  }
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

export const login: RequestHandler<
  ParamsDictionary,
  LoginResponse | ErrorResponse,
  Pick<SignupBody, 'email' | 'password'>
> = async (request, response) => {
  const { email, password } = request.body ?? {}

  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    response.status(400).json({ success: false, message: 'Email and password are required.' })
    return
  }

  const normalizedEmail = email.trim().toLowerCase()

  if (!emailPattern.test(normalizedEmail)) {
    response.status(400).json({ success: false, message: 'Enter a valid email address.' })
    return
  }

  const secret = process.env.JWT_SECRET
  if (!secret) {
    console.error('JWT_SECRET is not configured; login cannot issue tokens.')
    response.status(500).json({ success: false, message: 'Authentication service is not configured.' })
    return
  }

  try {
    const user = await User.findOne({ email: normalizedEmail }).select('+password')

    if (!user || !(await bcrypt.compare(password, user.password))) {
      response.status(401).json({ success: false, message: 'Invalid email or password.' })
      return
    }

    const configuredExpiration = process.env.JWT_EXPIRES_IN ?? '1d'
    const expiresIn = configuredExpiration as SignOptions['expiresIn']
    const token = jwt.sign({ userId: user.id }, secret, {
      algorithm: 'HS256',
      expiresIn,
    })

    response.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    })
  } catch (error) {
    console.error('Login failed:', error)
    response.status(500).json({ success: false, message: 'Unable to log in right now.' })
  }
}

export const getCurrentUser: RequestHandler<
  ParamsDictionary,
  CurrentUserResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  try {
    const user = await User.findById(authenticatedUser.userId).select('name email avatar bio')
    if (!user) {
      response.status(401).json({ success: false, message: 'Authenticated user was not found.' })
      return
    }

    response.status(200).json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar ?? null,
        bio: user.bio ?? null,
      },
    })
  } catch (error) {
    console.error('Authenticated user lookup failed:', error)
    response.status(500).json({ success: false, message: 'Unable to retrieve the current user.' })
  }
}
