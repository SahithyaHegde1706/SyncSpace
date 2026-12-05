import mongoose from 'mongoose'

let listenersRegistered = false

/**
 * Establishes a reusable Mongoose connection using `process.env.MONGODB_URI`.
 * Throws if the environment variable is missing or the connection fails.
 */
export async function connectDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose
  }

  const mongoUri = process.env.MONGODB_URI?.trim()
  if (!mongoUri) {
    throw new Error('MONGODB_URI environment variable is not defined')
  }

  if (!listenersRegistered) {
    mongoose.connection.on('error', (error) => {
      void error
      console.error('MongoDB runtime connection error.')
    })

    mongoose.connection.on('disconnected', () => {
      console.warn('MongoDB disconnected')
    })

    listenersRegistered = true
  }

  try {
    const connection = await mongoose.connect(mongoUri)
    console.log(`MongoDB connected: ${connection.connection.host}`)
    return connection
  } catch (error) {
    void error
    console.error('MongoDB connection failed. Verify the configured database connection and network access.')
    throw error
  }
}
