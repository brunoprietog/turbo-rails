require "test_helper"

class Turbo::BroadcastableTestHelperInstallationTest < ActiveSupport::TestCase
  test "the first application test can capture broadcasts through the configured adapter" do
    check = <<~'RUBY'
      require "active_support/test_case"

      abort "Turbo broadcast assertions are unavailable" unless ActiveSupport::TestCase.method_defined?(:assert_turbo_stream_broadcasts)

      test_case = Class.new(ActiveSupport::TestCase) do
        def verify_broadcast
          deliveries = []
          adapter = ActionCable.server.pubsub
          assert_instance_of ActionCable::SubscriptionAdapter::Inline, adapter
          adapter.subscribe("messages", deliveries.method(:push))

          assert_turbo_stream_broadcasts "messages", count: 1 do
            Turbo::StreamsChannel.broadcast_remove_to "messages", target: "message"
          end

          assert_turbo_stream_broadcasts "messages", count: 1
          assert_equal 1, deliveries.size
          assert_same adapter, ActionCable.server.pubsub
        end
      end

      result = test_case.new("verify_broadcast").run
      abort result.failures.map(&:message).join("\n") unless result.passed?
    RUBY

    environment = {
      "RAILS_ENV" => "test",
      "BUNDLE_GEMFILE" => File.expand_path("../../Gemfile", __dir__)
    }

    succeeded = nil
    output, errors = capture_subprocess_io do
      succeeded = system(environment, RbConfig.ruby, File.expand_path("../dummy/bin/rails", __dir__), "runner", check)
    end

    assert succeeded, output + errors
  end

  test "automatic assertions capture encoded payloads without extra deliveries" do
    adapter = ActionCable.server.pubsub
    deliveries = []
    listener = deliveries.method(:push)
    adapter.subscribe("messages", listener)

    encodes = 0
    coder = Object.new
    coder.define_singleton_method(:encode) do |message|
      encodes += 1
      ActiveSupport::JSON.encode(text: message, encode: encodes)
    end

    ActionCable.server.broadcast "messages", "before"
    captured = capture_broadcasts("messages") do
      Thread.new { ActionCable.server.broadcast "messages", "inside", coder: coder }.value
    end

    assert_equal [{ "text" => "inside", "encode" => 1 }], captured
    assert_broadcast_on "messages", "before"
    assert_broadcasts "messages", 2
    assert_equal ["before", captured.first], deliveries.map { |message| ActiveSupport::JSON.decode(message) }
    assert_equal 1, encodes
  ensure
    adapter&.unsubscribe("messages", listener)
  end

  test "automatic assertions preserve the order of nested broadcasts" do
    adapter = ActionCable.server.pubsub
    listener = ->(payload) do
      ActionCable.server.broadcast "messages", "nested" if ActiveSupport::JSON.decode(payload) == "initial"
    end
    adapter.subscribe("messages", listener)

    captured = capture_broadcasts("messages") do
      ActionCable.server.broadcast "messages", "initial"
    end

    assert_equal ["initial", "nested"], captured
  ensure
    adapter&.unsubscribe("messages", listener)
  end
end
