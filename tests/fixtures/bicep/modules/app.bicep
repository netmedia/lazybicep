param name string
param location string
param planId string
param sqlHost string
param dbName string
param vaultUri string
param queueEndpoint string

resource app 'Microsoft.Web/sites@2023-12-01' = {
  name: name
  location: location
  kind: 'app,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: planId
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'DOTNETCORE|9.0'
      appSettings: [
        { name: 'ConnectionStrings__Db', value: 'Server=tcp:${sqlHost},1433;Database=${dbName};Authentication=Active Directory Default' }
        { name: 'Payment__ApiKey', value: '@Microsoft.KeyVault(SecretUri=${vaultUri}secrets/payment-api-key)' }
        { name: 'Queues__Orders', value: queueEndpoint }
      ]
    }
  }
}

output principalId string = app.identity.principalId
output host string = app.properties.defaultHostName
