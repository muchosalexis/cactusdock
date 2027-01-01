fetch('/api/public/site')
  .then(response => response.json())
  .then(({contact}) => {
    if (!contact) return;
    const link = document.createElement('a');
    link.href = 'mailto:' + contact;
    link.textContent = contact;
    document.getElementById('contact').append(' — ', link);
  })
  .catch(() => {});
