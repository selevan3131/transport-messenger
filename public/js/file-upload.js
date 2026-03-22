// Загрузка файла на сервер
async function uploadFile(file, token) {
  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token },
      body: formData
    });

    if (!res.ok) {
      const err = await res.json();
      alert('Ошибка загрузки: ' + (err.error || 'Неизвестная ошибка'));
      return null;
    }

    return await res.json();
  } catch (err) {
    alert('Ошибка соединения при загрузке файла');
    return null;
  }
}
