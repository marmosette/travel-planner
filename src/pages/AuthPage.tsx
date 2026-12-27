import { Box, Button, FormControl, FormHelperText, FormLabel, Heading, Input, Text, VStack } from '@chakra-ui/react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { PageTransition } from '../components/layout/AppShell'
import { isEnabled } from '../services/features'

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <PageTransition>
    <Box maxW="440px" mx="auto" px={5} py={{ base: 10, md: 16 }}>
      <Box bg="cream" border="1px solid" borderColor="line" borderRadius="panel" p={{ base: 6, md: 9 }}>
        <Heading as="h1" fontSize="3xl" fontWeight={400} mb={6}>{title}</Heading>
        {children}
      </Box>
    </Box>
  </PageTransition>
)

export const AuthPage = ({ mode }: { mode: 'login' | 'register' }) => {
  const { user, register, login } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const signup = mode === 'register'

  const registrationOpen = isEnabled('auth.registration.enabled')
  if (user) return <Navigate to="/account" replace />
  if (signup && !registrationOpen) return <Navigate to="/login" replace />

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const field = (name: string) => String(data.get(name) ?? '')
    setError('')
    setBusy(true)
    try {
      if (signup) await register(field('name'), field('email'), field('password'))
      else await login(field('email'), field('password'))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось выполнить запрос')
      setBusy(false)
    }
  }

  return (
    <Panel title={signup ? 'Регистрация' : 'Вход'}>
      <form onSubmit={submit}>
        <VStack spacing={4} align="stretch">
          {signup && (
            <FormControl isRequired>
              <FormLabel>Имя</FormLabel>
              <Input name="name" autoComplete="name" minLength={2} maxLength={60} />
            </FormControl>
          )}
          <FormControl isRequired>
            <FormLabel>Почта</FormLabel>
            <Input name="email" type="email" autoComplete="email" maxLength={254} />
          </FormControl>
          <FormControl isRequired>
            <FormLabel>Пароль</FormLabel>
            <Input
              name="password"
              type="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              minLength={signup ? 8 : undefined}
              maxLength={128}
            />
            {signup && <FormHelperText>Не меньше 8 символов</FormHelperText>}
          </FormControl>
          {error && <Text role="alert" color="terracottaDark" fontWeight={600}>{error}</Text>}
          <Button type="submit" isLoading={busy}>{signup ? 'Зарегистрироваться' : 'Войти'}</Button>
        </VStack>
      </form>
      {registrationOpen && (
        <Text mt={5} color="muted">
          {signup ? 'Уже есть учётная запись? ' : 'Нет учётной записи? '}
          <Link to={signup ? '/login' : '/register'} style={{ textDecoration: 'underline' }}>
            {signup ? 'Войти' : 'Зарегистрироваться'}
          </Link>
        </Text>
      )}
    </Panel>
  )
}

export const AccountPage = () => {
  const { user, loading, logout } = useAuth()
  if (loading) return <Panel title="Профиль"><Text>Проверяем вход…</Text></Panel>
  if (!user) return <Navigate to="/login" replace />
  return (
    <Panel title={user.name}>
      <Text mb={6} color="muted">{user.email}</Text>
      <Button variant="outline" onClick={() => void logout()}>Выйти</Button>
    </Panel>
  )
}
