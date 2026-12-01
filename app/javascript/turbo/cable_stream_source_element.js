import { connectStreamSource, disconnectStreamSource } from "@hotwired/turbo"
import { getConsumer } from "./cable"
import snakeize from "./snakeize"

class TurboCableStreamSourceElement extends HTMLElement {
  static observedAttributes = ["channel", "signed-stream-name"]

  #disconnectTimeout
  #subscriptionRequest

  constructor() {
    super()
    this.addEventListener("turbo:before-morph-attribute", this.#preserveConnectedAttribute)
  }

  async connectedCallback() {
    connectStreamSource(this)
    clearTimeout(this.#disconnectTimeout)
    this.#disconnectTimeout = undefined
    if (!this.#subscriptionRequest) await this.#subscribe()
  }

  disconnectedCallback() {
    disconnectStreamSource(this)

    if (this.closest("[id][data-turbo-permanent]")) {
      // Turbo can reinsert a permanent element in another microtask of the same turn.
      this.#disconnectTimeout = setTimeout(() => {
        this.#disconnectTimeout = undefined
        this.#unsubscribe()
      })
    } else {
      this.#unsubscribe()
    }
  }

  async attributeChangedCallback(_name, oldValue, newValue) {
    if (this.#subscriptionRequest && oldValue !== newValue) {
      this.#unsubscribe()
      if (this.isConnected) await this.#subscribe()
    }
  }

  async #subscribe() {
    const request = this.#subscriptionRequest = {}
    this.subscriptionDisconnected()

    const onlyCurrent = (callback) => (...args) => {
      if (this.#subscriptionRequest === request) callback.apply(this, args)
    }

    try {
      const { subscriptions } = await getConsumer()
      if (this.#subscriptionRequest !== request) return

      if (this.isConnected) {
        const subscription = subscriptions.create(this.channel, {
          received: onlyCurrent((data) => {
            if (this.isConnected) this.dispatchMessageEvent(data)
          }),
          connected: onlyCurrent(this.subscriptionConnected),
          disconnected: onlyCurrent(this.subscriptionDisconnected)
        })

        if (this.#subscriptionRequest === request) {
          this.subscription = subscription
        } else {
          subscription.unsubscribe()
        }
      } else {
        this.#subscriptionRequest = undefined
      }
    } catch (error) {
      if (this.#subscriptionRequest === request) this.#unsubscribe()
      throw error
    }
  }

  #unsubscribe() {
    const subscription = this.subscription
    this.#subscriptionRequest = undefined
    this.subscription = undefined
    this.subscriptionDisconnected()
    subscription?.unsubscribe()
  }

  dispatchMessageEvent(data) {
    const event = new MessageEvent("message", { data })
    return this.dispatchEvent(event)
  }

  subscriptionConnected() {
    this.setAttribute("connected", "")
  }

  subscriptionDisconnected() {
    this.removeAttribute("connected")
  }

  get channel() {
    const channel = this.getAttribute("channel")
    const signed_stream_name = this.getAttribute("signed-stream-name")
    return { channel, signed_stream_name, ...snakeize({ ...this.dataset }) }
  }

  #preserveConnectedAttribute = (event) => {
    if (event.target === this && event.detail.attributeName === "connected") {
      event.preventDefault()
    }
  }
}


if (customElements.get("turbo-cable-stream-source") === undefined) {
  customElements.define("turbo-cable-stream-source", TurboCableStreamSourceElement)
}
