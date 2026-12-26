import Layout from "../components/Layout"
import React from 'react'
import DoctorList from '../components/DoctorList'

export default function DoctorsPage(){
  return (
    <Layout>
      <DoctorList />
    </Layout>
  )
}