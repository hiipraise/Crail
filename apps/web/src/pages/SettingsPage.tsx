import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { User, Trash2, BookOpen, LogOut, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useAuthStore } from '@/store/authStore'
import { useUIStore } from '@/store/uiStore'
import { settingsApi, usersApi } from '@/lib/api'
import type { ReadingDefaults } from '@/types'

type Section = 'profile' | 'reading' | 'account'

const sections = [
  { id: 'profile' as Section, icon: User, label: 'Profile' },
  { id: 'reading' as Section, icon: BookOpen, label: 'Reading' },
  { id: 'account' as Section, icon: Trash2, label: 'Account' }
]

const MAX_AVATAR_BYTES = 2 * 1024 * 1024

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.readAsDataURL(file)
  })

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

export default function SettingsPage() {
  const navigate = useNavigate()
  const { user, logout, updateUser } = useAuthStore()
  const { addToast } = useUIStore()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [active, setActive] = useState<Section>('profile')
  const [savingProfile, setSavingProfile] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [profileForm, setProfileForm] = useState({
    displayName: user?.displayName ?? '',
    bio: user?.bio ?? ''
  })

  // Reading defaults start as the stored ones, so the panel always shows what
  // the reader really uses.
  const [reading, setReading] = useState<ReadingDefaults>({
    fontFamily: 'serif',
    fontSize: 16,
    autoBookmark: true,
    hapticFeedback: true
  })
  const [loadingReading, setLoadingReading] = useState(true)
  const [savingReading, setSavingReading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoadingReading(true)
      try {
        const { data } = await settingsApi.get()
        if (!cancelled) setReading(data.reading)
      } catch (err) {
        addToast({
          title: 'Could not load your reading settings',
          description: errorText(err, ''),
          variant: 'error'
        })
      } finally {
        if (!cancelled) setLoadingReading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [addToast])

  const saveProfile = async () => {
    setSavingProfile(true)
    try {
      const form = new FormData()
      form.append('displayName', profileForm.displayName)
      form.append('bio', profileForm.bio)
      const { data } = await usersApi.updateProfile(form)
      updateUser(data)
      addToast({ title: 'Profile saved', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Failed to save', description: errorText(err, ''), variant: 'error' })
    } finally {
      setSavingProfile(false)
    }
  }

  const changePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (file.size > MAX_AVATAR_BYTES) {
      addToast({
        title: 'Photo is too large',
        description: 'Choose an image smaller than 2 MB.',
        variant: 'error'
      })
      event.target.value = ''
      return
    }

    setUploadingAvatar(true)
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const form = new FormData()
      form.append('avatar', dataUrl)
      const { data } = await usersApi.updateProfile(form)
      updateUser(data)
      addToast({ title: 'Photo updated', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Failed to update the photo', description: errorText(err, ''), variant: 'error' })
    } finally {
      setUploadingAvatar(false)
      event.target.value = ''
    }
  }

  const saveReading = async () => {
    setSavingReading(true)
    try {
      const { data } = await settingsApi.update(reading)
      setReading(data.reading)
      addToast({
        title: 'Reading preferences saved',
        description: 'New chapters open with these defaults.',
        variant: 'success'
      })
    } catch (err) {
      addToast({ title: 'Failed to save preferences', description: errorText(err, ''), variant: 'error' })
    } finally {
      setSavingReading(false)
    }
  }

  const deleteAccount = async () => {
    setDeleting(true)
    try {
      await usersApi.deleteAccount()
      logout()
      addToast({ title: 'Account deleted', description: 'Your stories and data are gone.', variant: 'success' })
      navigate('/')
    } catch (err) {
      addToast({ title: 'Could not delete the account', description: errorText(err, ''), variant: 'error' })
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/')
  }

  return (
    <div className="pb-24 md:pb-8">
      <div className="px-4 pt-6 pb-4">
        <h1 className="font-serif text-2xl font-bold">Settings</h1>
      </div>

      <div className="flex flex-col md:flex-row gap-0 md:gap-6 px-0 md:px-4">
        {/* Sidebar */}
        <aside className="md:w-52 shrink-0">
          <nav className="flex md:flex-col overflow-x-auto md:overflow-visible scrollbar-hide">
            {sections.map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => setActive(id)}
                aria-current={active === id ? 'page' : undefined}
                className={`flex items-center gap-3 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors md:rounded-lg ${
                  active === id
                    ? 'text-crail bg-crail-50 border-b-2 md:border-b-0 border-crail'
                    : 'text-cloudy-500 border-b-2 md:border-b-0 border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <Separator className="md:hidden" />

        {/* Content */}
        <div className="flex-1 px-4 md:px-0 pt-4 md:pt-0">
          <motion.div
            key={active}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {/* Profile */}
            {active === 'profile' && (
              <div className="space-y-5 max-w-lg">
                <h2 className="font-serif text-lg font-semibold">Profile</h2>

                <div className="flex items-center gap-4">
                  <Avatar className="h-16 w-16 text-xl">
                    <AvatarImage src={user?.avatar} />
                    <AvatarFallback>{user?.displayName?.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={changePhoto}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingAvatar}
                    >
                      {uploadingAvatar ? 'Uploading…' : 'Change photo'}
                    </Button>
                    <p className="text-xs text-cloudy-400 mt-1">JPG, PNG or WebP. Max 2 MB.</p>
                  </div>
                </div>

                <div>
                  <Label className="text-sm mb-1.5 block">Display name</Label>
                  <Input
                    value={profileForm.displayName}
                    onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })}
                    placeholder="Your display name"
                  />
                </div>

                <div>
                  <Label className="text-sm mb-1.5 block">Username</Label>
                  <Input value={user?.username ?? ''} disabled className="opacity-60" />
                  <p className="text-xs text-cloudy-400 mt-1">Username cannot be changed.</p>
                </div>

                <div>
                  <Label className="text-sm mb-1.5 block">Bio</Label>
                  <Textarea
                    value={profileForm.bio}
                    onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                    placeholder="Tell readers about yourself…"
                    rows={4}
                    maxLength={300}
                  />
                  <p className="text-xs text-cloudy-400 mt-1">{profileForm.bio.length}/300</p>
                </div>

                <Button onClick={saveProfile} disabled={savingProfile} className="gap-2">
                  {savingProfile ? 'Saving…' : <><Check className="h-4 w-4" /> Save changes</>}
                </Button>
              </div>
            )}

            {/* Reading preferences */}
            {active === 'reading' && (
              <div className="space-y-5 max-w-lg">
                <h2 className="font-serif text-lg font-semibold">Reading preferences</h2>
                <p className="text-sm text-cloudy-500">
                  These defaults apply the next time you open a chapter.
                </p>

                {loadingReading ? (
                  <div className="space-y-3">
                    <div className="h-12 rounded-xl bg-pampas-dark animate-pulse" />
                    <div className="h-12 rounded-xl bg-pampas-dark animate-pulse" />
                  </div>
                ) : (
                  <>
                    <div>
                      <Label className="text-sm mb-3 block">Default font</Label>
                      <div className="flex gap-2">
                        {(['serif', 'sans'] as const).map((font) => (
                          <button
                            key={font}
                            onClick={() => setReading({ ...reading, fontFamily: font })}
                            aria-pressed={reading.fontFamily === font}
                            className={`flex-1 py-3 rounded-xl border text-sm font-medium transition-colors ${
                              reading.fontFamily === font
                                ? 'border-crail bg-crail-50 text-crail'
                                : 'border-cloudy-200'
                            } ${font === 'serif' ? 'font-serif' : 'font-sans'}`}
                          >
                            {font === 'serif' ? 'Serif' : 'Sans-serif'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Label className="text-sm mb-2 block">Text size: {reading.fontSize}px</Label>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReading({ ...reading, fontSize: Math.max(12, reading.fontSize - 1) })}
                          disabled={reading.fontSize <= 12}
                        >
                          Smaller
                        </Button>
                        <span className="text-sm text-cloudy-500 w-12 text-center">{reading.fontSize}px</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReading({ ...reading, fontSize: Math.min(24, reading.fontSize + 1) })}
                          disabled={reading.fontSize >= 24}
                        >
                          Bigger
                        </Button>
                      </div>
                    </div>

                    {([
                      {
                        key: 'autoBookmark' as const,
                        label: 'Save my place',
                        desc: 'Remember the page while reading and when you leave a chapter'
                      },
                      {
                        key: 'hapticFeedback' as const,
                        label: 'Haptic feedback',
                        desc: 'Vibrate when you bookmark a page (mobile)'
                      }
                    ]).map(({ key, label, desc }) => (
                      <div key={key} className="flex items-center justify-between py-2 border-b border-cloudy-100 last:border-0">
                        <div>
                          <p className="text-sm font-medium">{label}</p>
                          <p className="text-xs text-cloudy-400">{desc}</p>
                        </div>
                        <Switch
                          checked={reading[key]}
                          onCheckedChange={(value) => setReading({ ...reading, [key]: value })}
                        />
                      </div>
                    ))}

                    <Button onClick={saveReading} disabled={savingReading} className="gap-2">
                      {savingReading ? 'Saving…' : <><Check className="h-4 w-4" /> Save preferences</>}
                    </Button>
                  </>
                )}
              </div>
            )}

            {/* Account */}
            {active === 'account' && (
              <div className="space-y-5 max-w-lg">
                <h2 className="font-serif text-lg font-semibold">Account</h2>

                <div className="p-4 bg-white border border-cloudy-200 rounded-xl space-y-3">
                  <p className="text-sm font-medium">Signed in as</p>
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={user?.avatar} />
                      <AvatarFallback>{user?.displayName?.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm font-medium">{user?.displayName}</p>
                      <p className="text-xs text-cloudy-400">{user?.email}</p>
                    </div>
                  </div>
                  <Button variant="outline" className="w-full gap-2" onClick={handleLogout}>
                    <LogOut className="h-4 w-4" /> Sign out
                  </Button>
                </div>

                <Separator />

                <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-3">
                  <h3 className="text-sm font-semibold text-red-700">Danger zone</h3>
                  <p className="text-xs text-red-600">
                    Deleting your account removes your stories, chapters, comments and reading data.
                    This cannot be undone.
                  </p>
                  {confirmDelete ? (
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-red-700">
                        Delete {user?.displayName} and all their work?
                      </p>
                      <div className="flex gap-2">
                        <Button variant="destructive" size="sm" className="gap-2" onClick={() => void deleteAccount()} disabled={deleting}>
                          <Trash2 className="h-4 w-4" /> {deleting ? 'Deleting…' : 'Yes, delete it all'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button variant="destructive" size="sm" className="gap-2" onClick={() => setConfirmDelete(true)}>
                      <Trash2 className="h-4 w-4" /> Delete account
                    </Button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  )
}
