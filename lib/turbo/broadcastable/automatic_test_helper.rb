require "turbo/broadcastable/test_helper"

module Turbo
  module Broadcastable
    module AutomaticTestHelper # :nodoc:
      # Use the same assertions without the hooks that install the test adapter.
      CableAssertions = ActionCable::TestHelper.dup
      CableAssertions.module_eval { remove_method :before_setup, :after_teardown }
      include Turbo::Streams::StreamName, CableAssertions, BroadcastAssertions
      private_constant :CableAssertions

      def before_setup # :nodoc:
        @turbo_broadcast_capture = Capture.new unless is_a?(ActionCable::TestHelper)
        Capture.start(@turbo_broadcast_capture)

        if @turbo_broadcast_capture
          server = ActionCable.server
          server.singleton_class.prepend(ServerObserver) unless server.is_a?(ServerObserver)
        end
        super
      end

      def after_teardown # :nodoc:
        super
      ensure
        Capture.finish
        @turbo_broadcast_capture = nil
      end

      def pubsub_adapter # :nodoc:
        # Rails replays buffered messages during assertions. Replay only into the capture.
        @turbo_broadcast_capture || super
      end

      class Capture
        @active = {}
        @lock = Mutex.new

        def self.start(capture)
          @lock.synchronize do
            (@active[Thread.current] ||= []) << capture
          end
        end

        def self.finish
          @lock.synchronize do
            if stack = @active[Thread.current]
              stack.pop
              @active.delete(Thread.current) if stack.empty?
            end
          end
        end

        def self.current
          @lock.synchronize do
            # Keep broadcasts attributed to their test thread. When there is only one
            # test, also capture broadcasts from workers outside that thread.
            @active.fetch(Thread.current) { @active.values.first if @active.one? }&.last
          end
        end

        def initialize
          @messages = Hash.new { |messages, stream| messages[stream] = [] }
          @lock = Mutex.new
        end

        def broadcast(stream, payload)
          @lock.synchronize { @messages[stream] << payload }
        end

        def broadcasts(stream)
          @lock.synchronize { @messages[stream].dup }
        end

        def clear_messages(stream)
          @lock.synchronize { @messages.delete(stream) }
        end
      end

      module ServerObserver
        def pubsub
          super.tap do |adapter|
            if !adapter.is_a?(AdapterObserver) && !adapter.frozen? && Capture.current
              adapter.singleton_class.prepend(AdapterObserver)
            end
          end
        end
      end

      module AdapterObserver
        def broadcast(stream, payload)
          capture = Capture.current
          super.tap { capture&.broadcast(stream, payload) }
        end
      end

      private_constant :Capture, :ServerObserver, :AdapterObserver
    end
  end
end
