#!/usr/bin/env ruby
# encoding: utf-8
# 跃读 (YueDu) — Lightweight Binary-Safe UTF-8 Local Static Server (works out of the box on macOS)

require 'webrick'
require 'uri'

port = (ARGV[0] || 8080).to_i
root = File.expand_path(__dir__)

MIME_TYPES = {
  '.html' => 'text/html; charset=utf-8',
  '.css'  => 'text/css; charset=utf-8',
  '.js'   => 'application/javascript; charset=utf-8',
  '.mjs'  => 'application/javascript; charset=utf-8',
  '.json' => 'application/json; charset=utf-8',
  '.webmanifest' => 'application/manifest+json; charset=utf-8',
  '.svg'  => 'image/svg+xml',
  '.png'  => 'image/png',
  '.jpg'  => 'image/jpeg',
  '.ico'  => 'image/x-icon',
  '.txt'  => 'text/plain; charset=utf-8',
  '.epub' => 'application/epub+zip',
}.freeze

server = WEBrick::HTTPServer.new(
  Port: port,
  BindAddress: '127.0.0.1',
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
  AccessLog: []
)

server.mount_proc('/') do |req, res|
  raw_path = URI.decode_www_form_component(req.path).sub(%r{\A/+}, '')
  raw_path = 'index.html' if raw_path.empty?

  candidate = File.expand_path(raw_path, root)
  unless candidate == root || candidate.start_with?(root + File::SEPARATOR)
    res.status = 403
    res['Content-Type'] = 'text/plain; charset=utf-8'
    res.body = 'Forbidden'
    next
  end

  candidate = File.join(candidate, 'index.html') if File.directory?(candidate)

  unless File.file?(candidate)
    res.status = 404
    res['Content-Type'] = 'text/plain; charset=utf-8'
    res.body = 'Not Found'
    next
  end

  body = File.binread(candidate)
  ext = File.extname(candidate).downcase
  res.status = 200
  res['Content-Type'] = MIME_TYPES[ext] || 'application/octet-stream'
  res['Content-Length'] = body.bytesize.to_s
  res['Cache-Control'] = 'no-store'
  res.body = body
end

trap('INT') { server.shutdown }
trap('TERM') { server.shutdown }

puts "跃读 (YueDu) running at http://127.0.0.1:#{port}"
$stdout.flush
server.start
