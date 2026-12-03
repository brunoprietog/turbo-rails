import { connectStreamSource, disconnectStreamSource } from "@hotwired/turbo"
import { getConsumer } from "./cable"
import snakeize from "./snakeize"

class TurboCableStreamSourceElement extends HTMLElement {
  static observedAttributes = ["channel", "signed-stream-name"]

  #unsubscribeTimeout
  #subscriptionToken

  constructor() {
    super()
    this.addEventListener("turbo:before-morph-attribute", this.#preserveConnectedAttribute)
  }

  async connectedCallback() {
    connectStreamSource(this)
    clearTimeout(this.#unsubscribeTimeout)
    this.#unsubscribeTimeout = undefined
    if (!this.#subscriptionToken) await this.#subscribe()
  }

  disconnectedCallback() {
    disconnectStreamSource(this)

    if (this.closest("[id][data-turbo-permanent]")) {
      // Turbo can reinsert a permanent element in another microtask of the same turn.
      this.#unsubscribeTimeout = setTimeout(() => {
        this.#unsubscribeTimeout = undefined
        this.#unsubscribe()
      })
    } else {
      this.#unsubscribe()
    }
  }

  async attributeChangedCallback(_name, oldValue, newValue) {
    if (this.#subscriptionToken && oldValue !== newValue) {
      this.#unsubscribe()
      if (this.isConnected) await this.#subscribe()
    }
  }

  async #subscribe() {
    const token = this.#subscriptionToken = {}
    const isCurrentSubscription = () => this.#subscriptionToken === token
    this.#clearConnectedAttribute()

    try {
      const { subscriptions } = await getConsumer()
      if (!isCurrentSubscription()) return

      if (!this.isConnected) {
        this.#subscriptionToken = undefined
        return
      }

      const subscription = subscriptions.create(this.channel, {
        received: (data) => {
          if (isCurrentSubscription() && this.isConnected) this.dispatchMessageEvent(data)
        },
        connected: () => {
          if (isCurrentSubscription()) this.#setConnectedAttribute()
        },
        disconnected: () => {
          if (isCurrentSubscription()) this.#clearConnectedAttribute()
        }
      })

      if (isCurrentSubscription()) {
        this.subscription = subscription
      } else {
        subscription.unsubscribe()
      }
    } catch (error) {
      if (isCurrentSubscription()) this.#unsubscribe()
      throw error
    }
  }

  #unsubscribe() {
    const subscription = this.subscription
    this.#subscriptionToken = undefined
    this.subscription = undefined
    this.#clearConnectedAttribute()
    subscription?.unsubscribe()
  }

  dispatchMessageEvent(data) {
    const event = new MessageEvent("message", { data })
    return this.dispatchEvent(event)
  }

  #setConnectedAttribute() {
    this.setAttribute("connected", "")
  }

  #clearConnectedAttribute() {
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
