// A project's own template (the import-bicep tests): App Service with its plan, SQL, Key Vault, storage with a
// queue, a role assignment, a module, a name made with uniqueString, and Redis (no kind in the catalog).
param prefix string = 'contoso-shop'
param env string
param location string = resourceGroup().location
param apiSku string = 'B1'
@secure()
param sqlAdminPassword string

var tags = { project: prefix, env: env }

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${prefix}-appplan-${env}'
  location: location
  sku: { name: apiSku }
  kind: 'linux'
  properties: { reserved: true }
  tags: tags
}

resource sqlServer 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: '${prefix}-sqlserv-${env}'
  location: location
  properties: { administratorLogin: 'sqladmin', administratorLoginPassword: sqlAdminPassword }
}

resource db 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sqlServer
  name: '${prefix}-sqldb-${env}'
  location: location
  sku: { name: 'S0' }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: '${prefix}-kv-${env}'
  location: location
  properties: { tenantId: subscription().tenantId, sku: { family: 'A', name: 'standard' }, enableRbacAuthorization: true }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'st${uniqueString(resourceGroup().id)}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
}

resource queues 'Microsoft.Storage/storageAccounts/queueServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource orders 'Microsoft.Storage/storageAccounts/queueServices/queues@2023-05-01' = {
  parent: queues
  name: 'orders'
}

module api 'modules/app.bicep' = {
  name: 'api'
  params: {
    name: '${prefix}-api-apiapp-${env}'
    location: location
    planId: plan.id
    sqlHost: sqlServer.properties.fullyQualifiedDomainName
    dbName: db.name
    vaultUri: vault.properties.vaultUri
    queueEndpoint: storage.properties.primaryEndpoints.queue
  }
}

resource redis 'Microsoft.Cache/redis@2024-03-01' = {
  name: '${prefix}-redis-${env}'
  location: location
  properties: { sku: { name: 'Basic', family: 'C', capacity: 0 } }
}

var queueSender = 'c6a89b2d-59bc-44d0-9896-0f6e12d7b80a'
resource sendOrders 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, 'api', queueSender)
  scope: storage
  properties: {
    principalId: api.outputs.principalId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', queueSender)
    principalType: 'ServicePrincipal'
  }
}

output apiHost string = api.outputs.host
