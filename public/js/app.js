// Kleine Helfer für das Frontend (keine Inline-Skripte wegen Content-Security-Policy).
document.addEventListener('DOMContentLoaded', () => {
  // Sicherheitsabfrage für Formulare mit data-confirm="Text"
  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      if (!window.confirm(form.dataset.confirm)) e.preventDefault();
    });
  });

  // Kasse: Kartenfelder nur bei Kreditkartenzahlung anzeigen
  const cardFields = document.getElementById('card-fields');
  if (cardFields) {
    const update = () => {
      const selected = document.querySelector('input[name="payment_method"]:checked');
      cardFields.hidden = !(selected && selected.dataset.needsCard === '1');
    };
    document.querySelectorAll('input[name="payment_method"]').forEach((r) => r.addEventListener('change', update));
    update();
  }

  // Formular automatisch absenden, wenn sich ein Filter ändert (data-autosubmit)
  document.querySelectorAll('[data-autosubmit]').forEach((el) => {
    el.addEventListener('change', () => el.form && el.form.submit());
  });
});
