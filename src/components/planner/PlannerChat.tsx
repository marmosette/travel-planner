import {
  Box, Button, Flex, Input, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter,
  ModalHeader, ModalOverlay, Spinner, Text, Textarea,
} from '@chakra-ui/react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { api, ApiError, type AssistantStatus } from '../../services/api'
import { useAppDispatch, useAppSelector } from '../../store/hooks'
import { plannerActions } from '../../store/plannerSlice'
import { tripsActions } from '../../store/tripsSlice'
import type { ChatMessage, CountryOption, TripRequest } from '../../types'
import { formatDateRange, formatMoney } from '../../utils/format'
import { Icon } from '../ui/Icon'

const storageKey = 'atlas.chat.v2'
const examples = ['Сравни Грузию и Армению', 'Что посмотреть в Киото?', 'Куда поехать к морю в мае?']

function readMessages(): ChatMessage[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
    if (Array.isArray(saved)) {
      return saved.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-32)
    }
  } catch { /* История доступна и без локального хранилища. */ }
  return []
}

interface Props {
  isOpen: boolean
  onClose: () => void
  countries: CountryOption[]
}

export function PlannerChat({ isOpen, onClose, countries }: Props) {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const draft = useAppSelector(s => s.planner.draft)
  const trips = useAppSelector(s => s.trips.items)
  const [messages, setMessages] = useState<ChatMessage[]>(readMessages)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [access, setAccess] = useState<AssistantStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [code, setCode] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loginPending, setLoginPending] = useState(false)
  const mode = checking ? 'Проверяю подключение…'
    : !access ? 'Нет связи с сервером'
    : access.configured ? 'GigaChat · ключ настроен'
    : access.accessRequired ? 'Ответы по каталогу'
    : 'Ответы по каталогу · GigaChat не подключён'
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const sending = useRef(false)

  useEffect(() => {
    if (!isOpen) return
    let active = true
    setChecking(true)
    setShowCode(false)
    setCode('')
    setLoginError('')
    api.status().then(result => {
      if (active) setAccess(result)
    }).catch(() => { if (active) setAccess(null) })
      .finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [isOpen])

  async function unlock() {
    if (loginPending || !code) return
    setLoginPending(true)
    setLoginError('')
    try {
      await api.unlock(code)
      setAccess({configured:true, session:true})
      setShowCode(false)
      input.current?.focus()
    } catch (e) {
      setLoginError(e instanceof Error ? e.message : 'Не удалось войти.')
    } finally {
      setCode('')
      setLoginPending(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    const frame = requestAnimationFrame(() => {
      if (log.current) log.current.scrollTop = log.current.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [messages, pending, error, isOpen])

  function remember(items: ChatMessage[]) {
    setMessages(items)
    try {
      if (items.length) localStorage.setItem(storageKey, JSON.stringify(items))
      else localStorage.removeItem(storageKey)
    } catch { /* Переписка остаётся в памяти вкладки. */ }
  }

  const countryName = (id: string) => countries.find(c => c.id === id)?.name

  function useFormValues() {
    const place = draft.country === 'surprise' ? 'Удиви меня' : countryName(draft.country)
    const pace = { active: 'активный', calm: 'спокойный', balanced: 'сбалансированный' }[draft.pace]
    const request = [
      'Составь маршрут', place, draft.startDate && draft.endDate && draft.startDate + ' — ' + draft.endDate,
      draft.travelers + ' чел', draft.budget + ' ₽', 'темп ' + pace, draft.interests.join(', '), draft.notes,
    ].filter(Boolean).join('. ')
    setText([text.trim(), request].filter(Boolean).join('\n').slice(0, 4000))
    input.current?.focus()
  }

  function applyCountry(country: string, values?: Partial<TripRequest>) {
    const fields = Object.fromEntries(Object.entries(values || {}).filter(([, value]) => value !== undefined))
    dispatch(plannerActions.updateDraft({ ...fields, country }))
    onClose()
  }

  async function send(value: string) {
    if (sending.current || !value.trim()) return
    sending.current = true
    setPending(true)
    setError('')
    setText('')
    const message: ChatMessage = { role: 'user', content: value.trim().slice(0, 4000) }
    const next = [...messages, message].slice(-31)
    setMessages(next)
    try {
      const { reply, trip, ...meta } = await api.chat(next)
      if (trip) dispatch(tripsActions.upsertTrip(trip))
      remember([...next, { role: 'assistant', content: reply, tripId: trip?.id, ...meta }])
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAccess({configured:false, accessRequired:true})
        setShowCode(true)
      }
      setMessages(messages)
      setText(value)
      setError(e instanceof Error ? e.message : 'Повторите запрос.')
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} initialFocusRef={input} isCentered scrollBehavior="inside" size="lg">
      <ModalOverlay bg="rgba(22,48,43,.38)" />
      <ModalContent bg="paper" color="ink" mx={3} my={3} borderRadius="24px" maxH="calc(100dvh - 24px)"
        h="min(650px, calc(100dvh - 24px))" overflow="hidden" boxShadow="var(--shadow-lift)">
        <ModalHeader px={{ base: 4, sm: 6 }} pt={5} pb={4} pr={12} borderBottom="1px solid" borderColor="line">
          <Flex gap={2} align="center">
            <Box color="terracotta"><Icon name="sparkles" size={20} /></Box>
            <Text as="span" fontFamily="heading" fontSize="xl" fontWeight={400}>Чат с Атласом</Text>
          </Flex>
          <Flex align="center" gap={2} mt={1} wrap="wrap">
            <Text fontSize="sm" fontWeight={500} color="inkSoft">{mode}</Text>
            {!checking && access?.accessRequired && (
              <Button size="xs" variant="link" color="terracottaDark" type="button" isDisabled={pending || loginPending}
                onClick={() => { setShowCode(!showCode); setLoginError(''); setCode('') }}>
                {showCode ? 'Отмена' : 'Включить ИИ'}
              </Button>
            )}
            {!checking && access?.session && (
              <Button size="xs" variant="link" color="terracottaDark" type="button" isDisabled={pending}
                onClick={() => { api.lock(); setAccess({configured:false, accessRequired:true}) }}>Выйти</Button>
            )}
          </Flex>
          {showCode && (
            <Box mt={2}>
              <Text fontSize="xs" fontWeight={500} mb={1}>Введи код демонстрации. Ключ Сбера здесь вводить нельзя.</Text>
              <Flex gap={2}>
                <Input type="password" size="sm" aria-label="Код демонстрации" autoComplete="off" maxLength={64}
                  value={code} isDisabled={loginPending} onChange={e => setCode(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void unlock() } }} />
                <Button type="button" size="sm" variant="accent" isLoading={loginPending} isDisabled={!code || pending}
                  onClick={() => void unlock()}>Войти</Button>
              </Flex>
              {loginError && <Text role="alert" fontSize="sm" color="terracottaDark">{loginError}</Text>}
            </Box>
          )}
        </ModalHeader>
        <ModalCloseButton type="button" aria-label="Закрыть чат" top={4} right={3} />
        <ModalBody px={{ base: 4, sm: 6 }} py={4} ref={log} minH={0} role="log" aria-live="polite">
          {!messages.length && (
            <Box>
              <Text mb={4} lineHeight={1.6}>
                Куда хотите поехать? Напишите направление, даты и бюджет или возьмите их из формы.
              </Text>
              <Flex direction="column" gap={2} align="start">
                {examples.map(q => (
                  <Button key={q} type="button" size="sm" variant="outline" bg="cream" whiteSpace="normal"
                    h="auto" py={2.5} onClick={() => void send(q)}>{q}</Button>
                ))}
              </Flex>
            </Box>
          )}
          {messages.map((m, i) => {
            const user = m.role === 'user'
            const trip = trips.find(t => t.id === m.tripId)
            return (
              <Box key={i} maxW={user ? '88%' : '100%'} w="fit-content" ml={user ? 'auto' : 0} mb={4}>
                {!user && (
                  <Text mb={1.5} color="terracottaDark" fontWeight={700} fontSize="sm">
                    Атлас · {m.provider === 'gigachat' ? 'GigaChat' : 'Каталог'}
                  </Text>
                )}
                {m.notice && <Text mb={2} fontSize="sm" color="terracottaDark">{m.notice}</Text>}
                <Text px={user ? 4 : 0} py={user ? 2.5 : 0} color={user ? 'cream' : 'ink'}
                  bg={user ? 'ink' : 'transparent'} borderRadius="18px 18px 4px 18px"
                  whiteSpace="pre-wrap" overflowWrap="anywhere" lineHeight={1.6}>{m.content}</Text>
                {m.ids?.length ? (
                  <Flex gap={2} mt={3} wrap="wrap">
                    {m.ids.map(id => countryName(id) && (
                      <Button type="button" size="sm" key={id} variant="outline" onClick={() => applyCountry(id, m.draft)}
                        title="Подставить в конструктор">{countryName(id)}</Button>
                    ))}
                  </Flex>
                ) : null}
                {trip && (
                  <Box border="1px solid" borderColor="line" borderRadius="18px" bg="cream" p={4} mt={3}>
                    <Text fontFamily="heading" fontSize="lg">{trip.title}</Text>
                    <Text fontSize="sm" my={2}>{formatDateRange(trip.dates.start, trip.dates.end)} · {formatMoney(trip.stats.budget)} ₽</Text>
                    <Button type="button" variant="accent" size="sm" onClick={() => { onClose(); navigate('/trip/' + trip.id) }}>
                      Открыть маршрут
                    </Button>
                  </Box>
                )}
                {m.tripId && !trip && <Text mt={2} fontSize="sm">Маршрут удалён из сохранённых поездок.</Text>}
              </Box>
            )
          })}
          {pending && <Flex align="center" gap={2}><Spinner size="sm" />Готовлю ответ…</Flex>}
          {error && <Text mt={3} role="alert" color="terracottaDark">{error}</Text>}
        </ModalBody>
        <ModalFooter display="block" p={{ base: 3, sm: 5 }} pt={2} borderTop="1px solid" borderColor="line">
          <Flex justify="space-between" mb={2} gap={1}>
            <Button type="button" size="sm" variant="ghost" px={2} isDisabled={pending || text.length >= 4000} onClick={useFormValues}>Взять из формы</Button>
            <Button type="button" size="sm" variant="ghost" px={2} isDisabled={pending || !messages.length}
              onClick={() => { remember([]); setText(''); setError(''); input.current?.focus() }}>Новый чат</Button>
          </Flex>
          <Flex align="center" gap={2}>
            <Textarea ref={input} aria-label="Сообщение Атласу" rows={2} minH="60px" maxLength={4000} resize="none"
              fontSize="16px" bg="cream" borderRadius="14px" borderColor="line" placeholder="Напишите о поездке…"
              value={text} onChange={e => setText(e.target.value)} isReadOnly={pending}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send(text)
                }
              }} />
            <Button type="button" variant="accent" px={4} isDisabled={!text.trim() || pending}
              isLoading={pending} onClick={() => void send(text)}>Отправить</Button>
          </Flex>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
