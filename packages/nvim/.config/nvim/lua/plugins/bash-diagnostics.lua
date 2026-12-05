return {
  {
    "neovim/nvim-lspconfig",
    opts = {
      servers = {
        bashls = {
          handlers = {
            ["textDocument/publishDiagnostics"] = function(err, result, ctx, config)
              if result then
                local name = vim.fs.basename(vim.uri_to_fname(result.uri))
                local is_env = name == ".env" or name:match("^%.env%.")

                -- Variables in .env and .env.* files may be used by other programs.
                -- Suppress only ShellCheck's unused-variable warning (SC2034) in those files.
                if is_env then
                  result.diagnostics = vim.tbl_filter(function(diagnostic)
                    local code = tostring(diagnostic.code)
                    return code ~= "2034" and code ~= "SC2034"
                  end, result.diagnostics or {})
                end
              end

              vim.lsp.diagnostic.on_publish_diagnostics(err, result, ctx, config)
            end,
          },
        },
      },
    },
  },
}
