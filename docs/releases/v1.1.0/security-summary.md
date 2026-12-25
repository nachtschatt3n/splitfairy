# Security review

**Pending.** An independent review of the shipped tree is required before the release. It should look at these points in particular:

- **H20.** Without `OLLAMA_URL` the server contacts no address, and no built-in private address is left in the server or the scripts.
- **Text from a receipt.** The labels of credits come from the model. They are data and get the same limits as items.
- **Payer after posting.** The check covers the edit form and `save_item`. A direct API call is not stopped. That is a known limit, not a protection.
- **Trip picture.** The server refuses viewers, outsiders, an archived trip and a photo of another trip.
