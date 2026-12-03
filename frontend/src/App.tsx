import { useState } from 'react'
import { EarlyAccessModal } from './components/EarlyAccessModal'
import { HeroSection } from './components/HeroSection'
import { LandingSections } from './components/LandingSections'
import { Navbar, type AuthModalIntent } from './components/Navbar'

function App() {
  const [modalIntent, setModalIntent] = useState<AuthModalIntent | null>(null)

  return (
    <div className="min-h-screen bg-[#f8f7ef] text-[#17251d]">
      <Navbar onOpenModal={setModalIntent} />

      <main>
        <HeroSection onOpenModal={setModalIntent} />
        <LandingSections onOpenModal={setModalIntent} />
      </main>

      <EarlyAccessModal
        intent={modalIntent}
        onClose={() => setModalIntent(null)}
      />
    </div>
  )
}

export default App
