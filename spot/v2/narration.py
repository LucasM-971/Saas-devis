import edge_tts,asyncio
lines=["Vingt-deux heures. Encore des devis ?","Et si vous retrouviez vos soirées ?","Avec Cotra, tout commence par une conversation.","L’assistant pose les bonnes questions.","Et votre devis se prépare, avec vos tarifs.","Vous vérifiez. Vous envoyez. C’est fait !","Essayez Cotra gratuitement pendant quatorze jours."]
async def main():
 for i,l in enumerate(lines):
  await edge_tts.Communicate(l,'fr-FR-VivienneMultilingualNeural',rate='+5%').save(f'{i}.mp3')
asyncio.run(main())
