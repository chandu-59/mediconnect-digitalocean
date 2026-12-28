import React, { useState } from 'react'
import { Api } from '../api/api'
import Layout from './Layout'
import { createLogger } from '../utils/logger'

const log = createLogger('PatientForm')

const INITIAL_FORM = {
  first_name: '',
  last_name: '',
  dob: '',
  phone: '',
  email: ''
}

export default function PatientForm({ onCreated }) {
  const [form, setForm] = useState(INITIAL_FORM)
  const [saved, setSaved] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const onChange = (e) => {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  const validate = () => {
    if (!form.first_name.trim()) return 'First name is required'
    if (!form.last_name.trim()) return 'Last name is required'

    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) {
      return 'Invalid email address'
    }

    if (!form.phone.trim()) return "Phone number is required"
    if (!/^[0-9+\-\s]{7,15}$/.test(form.phone)) {
      return 'Invalid phone number'
    }

    if (form.dob) {
      const dob = new Date(form.dob)
      if (dob > new Date()) {
        return 'Date of birth cannot be in the future'
      }
    }

    return null
  }

  async function onSubmit(e) {
    e.preventDefault()
    setSaved(null)
    setError(null)

    const validationError = validate()
    if (validationError) {
      setError(validationError)
      return
    }

    try {
      setLoading(true)
      const created = await Api.createPatient({
        name: [form.first_name.trim(), form.last_name.trim()].join(" "),
        date_of_birth: form.dob || null,
        phone: form.phone.trim(),
        email: form.email.trim(),
      })
      setSaved(created)
      onCreated?.(created)
      setForm(INITIAL_FORM)
    } catch (err) {
      log.error("Failed to save patient", err)
      setError(
        err?.data?.phone?.[0] || err?.data?.email?.[0] || err?.message ||
        'Failed to create patient. Please try again.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <Layout>
    <form
      onSubmit={onSubmit}
      className="card"
      style={{ display: 'grid', gap: 14, maxWidth: 520 }}
      noValidate
      aria-busy={loading}
    >
      <h2 style={{ marginBottom: 4 }}>New Patient</h2>

      {saved && <p role="status">Saved {saved.name} (ID {saved.patient_code || saved.id}).</p>}
      {error && (
        <div
          role="alert"
          className="alert alert-error"
          style={{ color: 'var(--danger-red)' }}
        >
          {error}
        </div>
      )}

      <div>
        <label className="label" htmlFor="first_name">
          First name *
        </label>
        <input
          id="first_name"
          className="input"
          name="first_name"
          value={form.first_name}
          onChange={onChange}
          required
          autoFocus
        />
      </div>

      <div>
        <label className="label" htmlFor="last_name">
          Last name *
        </label>
        <input
          id="last_name"
          className="input"
          name="last_name"
          value={form.last_name}
          onChange={onChange}
          required
        />
      </div>

      <div>
        <label className="label" htmlFor="dob">
          Date of birth
        </label>
        <input
          id="dob"
          className="input"
          type="date"
          name="dob"
          value={form.dob}
          onChange={onChange}
          max={new Date().toISOString().split('T')[0]}
        />
      </div>

      <div>
        <label className="label" htmlFor="phone">
          Phone *
        </label>
        <input
          id="phone"
          className="input"
          name="phone"
          required
          value={form.phone}
          onChange={onChange}
          inputMode="tel"
          placeholder="+91 98765 43210"
        />
      </div>

      <div>
        <label className="label" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          className="input"
          type="email"
          name="email"
          value={form.email}
          onChange={onChange}
          placeholder="patient@example.com"
        />
      </div>

      <small>Save clinical notes in a case sheet after creating the patient.</small>

      <button
        className="btn btn-primary"
        type="submit"
        disabled={loading}
      >
        {loading ? 'Saving…' : 'Save Patient'}
      </button>
    </form>
    </Layout>
  )
}
