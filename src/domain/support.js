// ANFORDERUNG: Abwicklungs- & Supportsysteme -> "Electronic Customer Care zur Kundenbindung"
// - FAQ (Self-Service)
// - Support-Tickets mit Nachrichtenverlauf (Kunde <-> Backoffice), auch für Gäste über ein Zugangs-Token
// - Bestellstatus-Abfrage (siehe routes/shop.js, /bestellstatus)
const { one, all, insert, update, run } = require('../db/database');
const { randomToken, nowSql } = require('../utils/format');

const STATUS = { open: 'Offen', answered: 'Beantwortet', closed: 'Geschlossen' };

function createTicket({ customer, name, email, subject, message, order_number }) {
  name = String(name || '').trim();
  email = String(email || '').trim();
  if (!name || !email.includes('@') || !String(subject || '').trim() || !String(message || '').trim()) {
    throw new Error('Bitte füllen Sie alle Felder aus.');
  }
  const id = insert('tickets', {
    customer_id: customer?.id || null, name, email,
    subject: subject.trim(), order_number: order_number || null, access_token: randomToken(16),
  });
  insert('ticket_messages', { ticket_id: id, author_type: 'customer', author_name: name, body: message.trim() });
  return getTicket(id);
}

function getTicket(id) {
  const ticket = one('SELECT * FROM tickets WHERE id = ?', id);
  if (ticket) ticket.messages = all('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY id', id);
  return ticket;
}

function addMessage(ticketId, authorType, authorName, body) {
  if (!String(body || '').trim()) throw new Error('Bitte eine Nachricht eingeben.');
  insert('ticket_messages', { ticket_id: ticketId, author_type: authorType, author_name: authorName, body: body.trim() });
  update('tickets', ticketId, { status: authorType === 'staff' ? 'answered' : 'open', updated_at: nowSql() });
}

const setStatus = (id, status) => STATUS[status] && update('tickets', id, { status, updated_at: nowSql() });
const listTickets = (status) =>
  status ? all('SELECT * FROM tickets WHERE status = ? ORDER BY updated_at DESC', status) : all('SELECT * FROM tickets ORDER BY updated_at DESC');
const listForCustomer = (customerId) => all('SELECT * FROM tickets WHERE customer_id = ? ORDER BY updated_at DESC', customerId);

// ---------- FAQ ----------
const listFaqs = () => all('SELECT * FROM faqs ORDER BY sort_order, id');
function saveFaq(id, { question, answer, sort_order }) {
  const row = { question: String(question || '').trim(), answer: String(answer || '').trim(), sort_order: parseInt(sort_order, 10) || 0 };
  if (!row.question || !row.answer) throw new Error('Frage und Antwort sind Pflichtfelder.');
  if (id) update('faqs', id, row);
  else insert('faqs', row);
}
const deleteFaq = (id) => run('DELETE FROM faqs WHERE id = ?', id);

module.exports = { STATUS, createTicket, getTicket, addMessage, setStatus, listTickets, listForCustomer, listFaqs, saveFaq, deleteFaq };
